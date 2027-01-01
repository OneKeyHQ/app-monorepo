import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactElement, Ref } from 'react';

import { useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';
import { FlatList, View } from 'react-native';

import {
  ActionList,
  Button,
  IconButton,
  Image,
  Page,
  SizableText,
  Skeleton,
  Spinner,
  TextArea,
  XStack,
  YStack,
  runAfterActionListClose,
} from '@onekeyhq/components';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  INTERCOM_MESSAGE_MAX_LENGTH,
  intercomMessageBlocks,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerModels';
import type {
  IIntercomBlock,
  IIntercomConversation,
  IIntercomMessengerSession,
  IIntercomPart,
  IIntercomImage as IPickedImage,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';
import {
  SUPPORT_TITLES,
  parseSupportContextPart,
  supportContextToText,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/supportContext';
import { uploadIntercomImage } from '@onekeyhq/shared/src/modules3rdParty/intercom/upload';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EIntercomRoutes,
  IIntercomParamList,
  IIntercomSupportRoute,
} from '@onekeyhq/shared/src/routes/intercom';
import { formatRelativeDate } from '@onekeyhq/shared/src/utils/dateUtils';
import {
  getKeyboardEventKey,
  useImeCompositionLock,
} from '@onekeyhq/shared/src/utils/imeUtils';
import type { IImeKeyboardEventLike } from '@onekeyhq/shared/src/utils/imeUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

import {
  findCreatedConversation,
  hasMessage,
} from '../client/findConversation';
import {
  finishLocatingSupportContext,
  leaveSupportContext,
  restoreSupportContext,
  takeSupportContextLogs,
  updateSupportContext,
  useSupportContext,
} from '../client/supportContextStore';
import { askForLogsInTab, uploadsLogsInTab } from '../client/supportLogHandoff';
import { useSupportLogJob } from '../client/supportLogStore';
import {
  holdSupportLogs,
  startSupportLogUpload,
} from '../client/supportLogUpload';
import { MessagePart, MessagePartSkeleton } from '../components/MessagePart';
import { SupportAvatars } from '../components/SupportAvatar';
import { SupportContextRequest } from '../components/SupportContextCard';
import { SupportError } from '../components/SupportError';
import {
  SupportLogsBubble,
  SupportLogsOption,
  SupportLogsRequest,
} from '../components/SupportLogs';
import { SupportPageHeader } from '../components/SupportPageHeader';
import {
  SupportPrimeNote,
  useSupportIsPrime,
} from '../components/SupportPrimeNote';
import { SupportSessionBoundary } from '../components/SupportSessionBoundary';
import { useSupportAutoScroll } from '../hooks/useSupportAutoScroll';
import { useSupportNavigation } from '../hooks/useSupportNavigation';
import { useSupportResource } from '../hooks/useSupportResource';
import { cleanSupportImage, pickSupportImage } from '../utils/pickSupportImage';

import type { ISentMessage } from '../client/findConversation';
import type { ISupportSessionProps } from '../components/SupportSessionBoundary';
import type { RouteProp } from '@react-navigation/native';
import type { TextInputInstance } from 'react-native';

type IOutgoing = {
  id: string;
  createdAt?: number;
  text: string;
  image?: IPickedImage;
  blocks?: IIntercomBlock[];
  quickReply?: { partId: string; replyId: string };
  // The card of this page (supportContextStore), which shows its own state.
  contextId?: string;
  status: 'sending' | 'failed';
};

// Stands in for an existing thread, which has bubbles from both sides.
const MESSAGE_PLACEHOLDERS = [
  { isAdmin: true, width: 220 },
  { isAdmin: false, width: 160 },
  { isAdmin: true, width: 260 },
];

const isLogsPart = (part: IIntercomPart) =>
  parseSupportContextPart(part)?.title === 'logs';

// Seconds. The official Messenger, too, starts anew after a closed one.
const ONGOING_PERIOD = 7 * 24 * 60 * 60;

// The conversation that something from a page goes on with, if there is one.
async function findOngoingConversation(session: IIntercomMessengerSession) {
  const since = Date.now() / 1000 - ONGOING_PERIOD;
  const { conversations } = await session.listConversations();
  const [latest] = conversations
    .filter(
      ({ canReply, closed, updatedAt }) =>
        canReply && !closed && updatedAt > since,
    )
    .toSorted((a, b) => b.updatedAt - a.updatedAt);
  // The inbox has only the last message.
  return latest && session.getConversation(latest.id);
}

// A tablet browser that requests the desktop site sends a desktop user agent,
// so only its primary pointer tells that typing happens on screen.
const isTouchFirst = () =>
  globalThis.matchMedia?.('(pointer: coarse)')?.matches ?? false;

// Puts a discarded message back without losing what was typed meanwhile.
type ISupportComposerHandle = { restoreText: (text: string) => void };

// A one-line composer is as tall as a 32 dp button plus its 6 dp inset, and
// fully rounded at that height.
const COMPOSER_BUTTON = 32;
const COMPOSER_RADIUS = 22;
const COMPOSER_MAX_HEIGHT = 140;
const INTRO_CENTERED_STYLE = {
  flexGrow: 1,
  justifyContent: 'center' as const,
  paddingBottom: 64,
};

type IComposerKeyEvent = IImeKeyboardEventLike & {
  shiftKey?: boolean;
  preventDefault?: () => void;
};

// Page.Footer hands its children to the page one effect after the screen
// renders. The draft therefore lives here, beside the field: a value arriving
// that late resets the field mid-keystroke, dropping characters and breaking
// IME composition.
function SupportComposer({
  ref,
  editable,
  busy,
  placeholder,
  image,
  failed,
  onPickImage,
  onRemoveImage,
  contextAction,
  onAddLogs,
  onSend,
}: {
  ref: Ref<ISupportComposerHandle>;
  editable: boolean;
  // A message is on its way: typing goes on, sending waits. Disabling the
  // field instead would blur it and drop the keyboard after every send.
  busy: boolean;
  placeholder?: string;
  image?: IPickedImage;
  failed: boolean;
  onPickImage: () => Promise<void>;
  onRemoveImage: () => void;
  // Brings back the card that the user closed.
  contextAction?: { label: string; onPress: () => void };
  onAddLogs?: () => void;
  // True when the message was taken and the draft can be cleared.
  onSend: (text: string) => boolean;
}) {
  const intl = useIntl();
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const composition = useImeCompositionLock();
  useImperativeHandle(
    ref,
    () => ({
      restoreText: (text: string) =>
        setDraft((current) => (current.trim() ? `${text}\n${current}` : text)),
    }),
    [],
  );
  // A web textarea keeps the height of its `rows`; it follows its text here,
  // as the native field does by itself.
  const input = useRef<TextInputInstance>(null);
  useLayoutEffect(() => {
    if (platformEnv.isNative) return;
    const element = input.current as unknown as HTMLTextAreaElement | null;
    if (!element?.style) return;
    element.style.height = '0px';
    element.style.height = `${Math.min(
      COMPOSER_MAX_HEIGHT,
      Math.max(COMPOSER_BUTTON, element.scrollHeight),
    )}px`;
  }, [draft]);
  const submit = () => {
    if (onSend(draft)) setDraft('');
  };
  const onKeyPress = (event: IComposerKeyEvent) => {
    // Enter sends and Shift+Enter breaks the line. An Enter that only confirms
    // an IME candidate belongs to the input method, and one from an on-screen
    // keyboard is a line break. The pointer is read per key press because a
    // keyboard can be attached or detached while the composer is open.
    if (
      getKeyboardEventKey(event) !== 'Enter' ||
      event.shiftKey ||
      composition.shouldIgnoreKeyboardEvent(event) ||
      isTouchFirst()
    )
      return;
    event.preventDefault?.();
    submit();
  };
  // An on-screen keyboard has no Shift+Enter, so in the apps and on mobile web
  // its return key keeps breaking the line and the button sends.
  const keyboardProps =
    platformEnv.isNative || platformEnv.isWebMobile
      ? undefined
      : {
          onKeyPress,
          onCompositionStart: composition.start,
          onCompositionEnd: composition.end,
        };
  // The apps read `accessibilityLabel`; on web only `aria-label` reaches the
  // element.
  const removeImageLabel = intl.formatMessage({
    id: ETranslations.global_cancel,
  });
  const addImageLabel = intl.formatMessage({ id: ETranslations.global_add });
  const sendLabel = intl.formatMessage({ id: ETranslations.global_send });
  const hasMenu = !!contextAction || !!onAddLogs;
  const addButton = (
    <IconButton
      testID="support-add-image"
      icon="PlusLargeOutline"
      accessibilityLabel={addImageLabel}
      aria-label={addImageLabel}
      // A filled disc like the send button, so both ends of the field
      // read as the same 32 dp control.
      variant="secondary"
      m={0}
      width={COMPOSER_BUTTON}
      height={COMPOSER_BUTTON}
      p={0}
      iconSize="$4.5"
      disabled={busy || !editable}
      onPress={
        hasMenu
          ? undefined
          : () => {
              void onPickImage();
            }
      }
    />
  );
  return (
    // Same side margin as the messages above it.
    <YStack px="$4" pb="$3" pt="$2" bg="$bgApp">
      {failed ? (
        <SizableText size="$bodySm" color="$textCritical" px="$1" pb="$1.5">
          {intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          })}
        </SizableText>
      ) : null}
      <YStack
        testID="support-composer"
        // A quiet field on the page: a soft fill and a hairline edge that only
        // darkens a step on focus, instead of a black outline.
        bg="$bgSubdued"
        borderWidth={1}
        borderColor={focused ? '$borderStrong' : '$borderSubdued'}
        borderRadius={COMPOSER_RADIUS}
        borderCurve="continuous"
        overflow="hidden"
        opacity={editable ? 1 : 0.6}
      >
        {image ? (
          // The remove button overhangs the thumbnail's corner; its parent
          // reserves that room, as Android drops touches outside a parent.
          <XStack pl="$2" pt="$0.5">
            <YStack pt={6} pr={6}>
              <Image
                source={{ uri: image.path }}
                cachePolicy="none"
                width={56}
                height={56}
                borderRadius="$2.5"
                resizeMode="cover"
              />
              <IconButton
                testID="support-remove-image"
                icon="CrossedSmallOutline"
                accessibilityLabel={removeImageLabel}
                aria-label={removeImageLabel}
                size="small"
                iconSize="$4"
                position="absolute"
                top={0}
                right={0}
                bg="$bgInverse"
                hoverStyle={{ bg: '$bgInverseHover' }}
                pressStyle={{ bg: '$bgInverseActive' }}
                iconProps={{ color: '$iconInverse' }}
                p="$0.5"
                onPress={onRemoveImage}
              />
            </YStack>
          </XStack>
        ) : null}
        {/* One row while short; the field grows upward and the buttons stay
            on its last line. */}
        <XStack alignItems="flex-end" p="$1.5" gap="$1">
          {hasMenu ? (
            <ActionList
              title={addImageLabel}
              placement="top-start"
              disabled={busy || !editable}
              items={[
                {
                  testID: 'support-add-photo',
                  icon: 'ImageMountainsOutline',
                  label: intl.formatMessage({
                    id: ETranslations.scan_select_a_photo,
                  }),
                  onPress: (close) => {
                    // The photo library cannot open over a closing sheet, and a
                    // browser opens its picker only within the press.
                    if (platformEnv.isNative)
                      return runAfterActionListClose(close, onPickImage);
                    close();
                    void onPickImage();
                  },
                },
                ...(contextAction
                  ? [
                      {
                        testID: 'support-add-context',
                        icon: 'FileTextOutline' as const,
                        label: contextAction.label,
                        onPress: (close: () => void) => {
                          close();
                          contextAction.onPress();
                        },
                      },
                    ]
                  : []),
                ...(onAddLogs
                  ? [
                      {
                        testID: 'support-add-logs',
                        icon: SUPPORT_TITLES.logs.icon,
                        label: intl.formatMessage({
                          id: SUPPORT_TITLES.logs.label,
                        }),
                        onPress: (close: () => void) => {
                          close();
                          onAddLogs();
                        },
                      },
                    ]
                  : []),
              ]}
              renderTrigger={addButton}
            />
          ) : (
            addButton
          )}
          <TextArea
            ref={input}
            testID="support-message-input"
            accessibilityLabel={intl.formatMessage({
              id: ETranslations.global_contact_us,
            })}
            flex={1}
            // The apps size one line from their padding below and center it in
            // the row, so a smaller font (narrow screens, system font size)
            // stays level with the buttons too.
            minHeight={platformEnv.isNative ? undefined : COMPOSER_BUTTON}
            alignSelf={platformEnv.isNative ? 'center' : undefined}
            maxHeight={COMPOSER_MAX_HEIGHT}
            // iOS and Android cap a field at `numberOfLines`, so the apps leave
            // it unset and the field grows with its text up to `maxHeight`. On
            // web it is the textarea's starting `rows`.
            numberOfLines={platformEnv.isNative ? undefined : 1}
            height="auto"
            borderWidth={0}
            borderRadius={0}
            bg="transparent"
            px="$1"
            // One line fills the 32 dp box, level with the buttons, and keeps
            // its place as the field grows. Web has a 24 dp line height. The
            // apps drop it (19 pt on iOS; about 22 dp for Android's first line
            // with its font padding), so their padding fills the rest, split to
            // put the glyphs on the button icons' center (measured). Centering
            // the text inside the field would stop Android scrolling past
            // `maxHeight`.
            {...(platformEnv.isNativeAndroid
              ? { pt: 6.5, pb: 3.5 }
              : { py: platformEnv.isNativeIOS ? 6.5 : '$1' })}
            // The outline reset is web-only. On Android a focus style drops the
            // field's padding while it is focused.
            focusStyle={platformEnv.isNative ? undefined : { outlineWidth: 0 }}
            // A discarded message put back beside new text may run past the
            // limit. Android's length filter would cut the restored text
            // without telling `draft`, so the field holds what it is given and
            // only stops it from growing further.
            maxLength={Math.max(INTERCOM_MESSAGE_MAX_LENGTH, draft.length)}
            value={draft}
            onChangeText={setDraft}
            {...keyboardProps}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            editable={editable}
            placeholder={placeholder}
          />
          <IconButton
            testID="support-send"
            icon="ArrowTopOutline"
            accessibilityLabel={sendLabel}
            aria-label={sendLabel}
            variant="primary"
            width={COMPOSER_BUTTON}
            height={COMPOSER_BUTTON}
            p={0}
            iconSize="$5"
            disabled={busy || !editable || (!draft.trim() && !image)}
            onPress={submit}
          />
        </XStack>
      </YStack>
    </YStack>
  );
}

function SupportConversationContent({
  session,
  active,
  route,
  sessionError,
  onCreated,
}: {
  session?: IIntercomMessengerSession;
  active: boolean;
  route: IIntercomSupportRoute;
  sessionError?: () => void;
  onCreated: (id: string) => void;
}) {
  const intl = useIntl();
  const navigation = useSupportNavigation();
  const isPrime = useSupportIsPrime();
  const [conversationId, setConversationId] = useState(route.conversationId);
  const supportContext = useSupportContext(route.composeId);
  const { key: pageKey } = useRoute();
  const logJob = useSupportLogJob({ pageKey, conversationId });
  // Opened with something to send. A page that was there before and is handed
  // something stays with the conversation it has, a new one too.
  const [joinsOngoing] = useState(
    !!supportContext && !supportContext.attempted && !conversationId,
  );
  const load = useCallback(async () => {
    if (!session) throw new OneKeyLocalError('Support session is unavailable');
    if (conversationId) {
      const conversation = await session.getConversation(conversationId);
      return { conversation, open: undefined };
    }
    const [open, conversation] = await Promise.all([
      session.getOpen(),
      joinsOngoing ? findOngoingConversation(session) : undefined,
    ]);
    return conversation
      ? { conversation, open: undefined }
      : { conversation, open };
  }, [session, conversationId, joinsOngoing]);
  const resource = useSupportResource(load, active, !!conversationId);
  const refreshConversation = resource.refresh;
  // Placeholders cover only the first answer; later retries keep the screen.
  const initialLoading = !sessionError && !resource.settled;
  const composer = useRef<ISupportComposerHandle>(null);
  const [image, setImage] = useState<IPickedImage>();
  const [pending, setPending] = useState<IOutgoing>();
  const [confirmed, setConfirmed] = useState<IIntercomPart[]>([]);
  const [createdConversation, setCreatedConversation] =
    useState<IIntercomConversation>();
  const [actionFailed, setActionFailed] = useState(false);
  const sending = useRef(false);
  const alive = useRef(true);
  const pickedFiles = useRef(new Set<string>());
  const uploadController = useRef<AbortController | undefined>(undefined);
  const list = useRef<FlatList<IIntercomPart>>(null);
  useEffect(() => {
    alive.current = true;
    const files = pickedFiles.current;
    return () => {
      alive.current = false;
      uploadController.current?.abort();
      for (const path of files)
        void cleanSupportImage(path).catch(() => undefined);
    };
  }, []);
  const current =
    resource.data?.conversation ??
    (createdConversation?.id === conversationId
      ? createdConversation
      : undefined);
  const open = resource.data?.open;
  // Workspaces without a new-conversation welcome in this language still
  // have the home screen's introduction ("How can we help?").
  const introText = open?.welcome || open?.appearance.introduction;
  const acceptConversation = useCallback(
    (conversation: IIntercomConversation) => {
      if (!alive.current) return;
      setCreatedConversation(conversation);
      setConfirmed(conversation.parts);
      setConversationId(conversation.id);
      // Found by another message, it may still miss this one.
      setPending((previous) =>
        previous && !hasMessage(conversation, previous.id)
          ? previous
          : undefined,
      );
      onCreated(conversation.id);
      navigation.setParams({ conversationId: conversation.id });
    },
    [navigation, onCreated],
  );
  const ongoing = resource.data?.conversation;
  useEffect(() => {
    if (!conversationId && ongoing) acceptConversation(ongoing);
  }, [acceptConversation, conversationId, ongoing]);
  // Messages that may have created a conversation without telling us. The card
  // leaves the composer free meanwhile, and another card may take its place.
  const [lostCards, setLostCards] = useState<ISentMessage[]>([]);
  const unresolved = useMemo(() => {
    const messages = [...lostCards];
    if (pending?.status === 'failed') messages.push(pending);
    if (supportContext?.attempted)
      messages.push({
        id: supportContext.clientId,
        createdAt: supportContext.createdAt,
      });
    return messages;
  }, [lostCards, pending, supportContext]);
  const recoverCreation = useCallback(async () => {
    if (!session) return undefined;
    return findCreatedConversation(session, unresolved);
  }, [session, unresolved]);
  const recovery = useSupportResource(
    recoverCreation,
    active &&
      !conversationId &&
      pending?.status !== 'sending' &&
      unresolved.length > 0,
    true,
  );
  useEffect(() => {
    if (recovery.data) acceptConversation(recovery.data);
  }, [recovery.data, acceptConversation]);
  const lastReceiptData = useRef<IIntercomConversation | undefined>(undefined);
  useEffect(() => {
    if (current === lastReceiptData.current) return;
    lastReceiptData.current = current;
    if (active && current && !current.read && current.id === conversationId)
      // Mark only a conversation committed to the active screen as read.
      void session?.markRead(current.id).catch(() => undefined);
  }, [active, conversationId, current, session]);
  // The logs may start the conversation, when nothing was written before.
  const logConversation = logJob?.conversation;
  useEffect(() => {
    if (!conversationId && logConversation) acceptConversation(logConversation);
  }, [acceptConversation, conversationId, logConversation]);
  const logPart = logJob?.part;
  // Stays when other logs take the place of this job.
  useEffect(() => {
    if (logPart) setConfirmed((previous) => [...previous, logPart]);
  }, [logPart]);
  const parts = useMemo(() => {
    const all = new Map<string, IIntercomPart>();
    for (const part of [
      ...(current?.parts ?? open?.initialParts ?? []),
      ...confirmed,
      ...(logPart ? [logPart] : []),
    ]) {
      if (!all.has(part.id)) all.set(part.id, part);
    }
    return Array.from(all.values()).toSorted(
      (a, b) => a.createdAt - b.createdAt,
    );
  }, [current, open, confirmed, logPart]);
  const pendingLogs =
    logJob &&
    logJob.stage !== 'sent' &&
    !parts.some((part) => part.clientId === logJob.clientId)
      ? logJob
      : undefined;
  // Nothing to follow before the first message: following would scroll the
  // centered greeting off screen when the keyboard shrinks the thread.
  // The card has its buttons at the end, so it is followed like a message.
  const contextStatus =
    supportContext?.status === 'dismissed' || supportContext?.status === 'sent'
      ? undefined
      : supportContext?.status;
  const asksForLogs = !!route.logs && !contextStatus && !pendingLogs;
  const { scrollProps, followLatest, stopFollowing, locate } =
    useSupportAutoScroll(
      list,
      active &&
        (parts.length > 0 ||
          !!pending ||
          !!contextStatus ||
          !!pendingLogs ||
          asksForLogs),
      !parts.length,
    );
  useEffect(() => {
    setPending((previous) =>
      previous && parts.some((part) => part.clientId === previous.id)
        ? undefined
        : previous,
    );
  }, [parts]);
  // The message is what tells that it was sent, however that came to light:
  // also before the app was started again, when only its text tells.
  const contextIndex = useMemo(() => {
    if (!supportContext) return -1;
    const { attempted, clientId, text } = supportContext;
    return parts.findIndex((part) => {
      if (part.clientId === clientId) return true;
      const context = attempted ? undefined : parseSupportContextPart(part);
      return !!context && supportContextToText(context) === text;
    });
  }, [parts, supportContext]);
  const contextPart = parts[contextIndex];
  const startLogs = useCallback(
    (targetId?: string) => {
      if (uploadsLogsInTab()) void askForLogsInTab(targetId);
      else
        startSupportLogUpload({
          userId: route.userId,
          pageKey,
          conversationId: targetId,
        });
    },
    [pageKey, route.userId],
  );
  useEffect(() => {
    if (!supportContext || !contextPart || !conversationId) return;
    updateSupportContext(supportContext.id, {
      status: 'sent',
      conversationId,
      locate: contextPart.clientId !== supportContext.clientId,
    });
    if (takeSupportContextLogs(supportContext.id)) startLogs(conversationId);
  }, [supportContext, contextPart, conversationId, startLogs]);
  const locateId =
    supportContext?.locate && contextPart ? supportContext.id : undefined;
  useEffect(() => {
    if (!locateId) return;
    locate(contextIndex);
    finishLocatingSupportContext(locateId);
  }, [contextIndex, locate, locateId]);
  // The card may still be on its way from a page that was closed since.
  const busy =
    !!pending ||
    contextStatus === 'sending' ||
    // The logs are starting the conversation.
    (pendingLogs?.stage === 'sending' && !pendingLogs.conversationId);
  const canReply =
    active && (current?.canReply ?? open?.canWriteMessage ?? false);
  const repliesBlocked = current?.repliesBlocked ?? false;
  const header = current?.header ?? open?.header;
  // A conversation just created already has its header from the receipt, even
  // though its first read is still pending.
  const headerLoading = initialLoading && !header;
  // A new conversation shows the team's faces in its greeting, not twice.
  const headerAvatars = conversationId ? header?.avatars : undefined;
  const renderHeaderTitle = useCallback(
    () =>
      headerLoading ? (
        <XStack
          testID="support-chat-header-skeleton"
          gap="$2.5"
          alignItems="center"
        >
          {conversationId ? <Skeleton w={28} h={28} radius="round" /> : null}
          <Skeleton.HeadingMd />
        </XStack>
      ) : (
        // The avatars first, then the name with the subtitle under it, both
        // starting at the same edge. The iOS bar centers this block as a whole;
        // elsewhere it starts after the back button (OK-69644).
        <XStack gap="$2.5" alignItems="center" maxWidth={240}>
          {headerAvatars?.length ? (
            <SupportAvatars avatars={headerAvatars} size={28} />
          ) : null}
          <YStack flexShrink={1}>
            <SizableText size="$headingMd" numberOfLines={1}>
              {header?.title || 'OneKey'}
            </SizableText>
            {header?.subtitle ? (
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                numberOfLines={1}
              >
                {header.subtitle}
              </SizableText>
            ) : null}
          </YStack>
        </XStack>
      ),
    [conversationId, header, headerAvatars, headerLoading],
  );
  const send = useCallback(
    async (outgoing: IOutgoing) => {
      if (!session || sending.current || !active) return;
      // A closed conversation rejects quick replies as well as typed ones.
      if (outgoing.quickReply && repliesBlocked) return;
      sending.current = true;
      // One that was just found is on the screen before the page has its id.
      const currentId = conversationId ?? ongoing?.id;
      let prepared: IOutgoing = {
        ...outgoing,
        createdAt: outgoing.createdAt ?? Math.floor(Date.now() / 1000),
      };
      setPending({ ...prepared, status: 'sending' });
      if (prepared.contextId)
        updateSupportContext(prepared.contextId, {
          status: 'sending',
          attempted: true,
          createdAt: prepared.createdAt,
          conversationId: currentId,
        });
      // Whoever goes on without the card finds it behind the add button.
      else if (supportContext && contextStatus)
        updateSupportContext(supportContext.id, { status: 'dismissed' });
      if (route.logs) navigation.setParams({ logs: undefined });
      const releaseLogs = currentId ? undefined : holdSupportLogs(pageKey);
      let sentTo: string | undefined;
      const markSent = (id: string) => {
        sentTo = id;
        if (!prepared.contextId) return;
        updateSupportContext(prepared.contextId, {
          status: 'sent',
          conversationId: id,
        });
        if (takeSupportContextLogs(prepared.contextId)) startLogs(id);
      };
      followLatest();
      try {
        await session.assertCurrent();
        if (!alive.current) return;
        let targetId = currentId;
        // Whether this message, or the card before it, already went through.
        const accepted =
          targetId && outgoing.status === 'failed'
            ? await session.getConversation(targetId)
            : undefined;
        const created =
          !targetId && unresolved.length
            ? await findCreatedConversation(session, unresolved)
            : undefined;
        if (!alive.current) return;
        if (created) {
          acceptConversation(created);
          targetId = created.id;
          if (prepared.contextId)
            updateSupportContext(prepared.contextId, {
              conversationId: created.id,
            });
        }
        const existing = accepted ?? created;
        if (existing && hasMessage(existing, prepared.id)) {
          markSent(existing.id);
          setConfirmed(existing.parts);
          setPending(undefined);
          return;
        }
        let blocks =
          prepared.blocks ??
          (prepared.text.trim() ? intercomMessageBlocks(prepared.text) : []);
        if (prepared.image && !prepared.blocks) {
          const controller = new AbortController();
          uploadController.current = controller;
          blocks = [
            ...blocks,
            await uploadIntercomImage(
              session,
              prepared.image,
              controller.signal,
            ),
          ];
        }
        prepared = { ...prepared, blocks };
        if (!alive.current) return;
        const message = {
          clientId: prepared.id,
          createdAt: prepared.createdAt,
          blocks,
        };
        if (targetId) {
          // A suggestion of a new conversation has no part to reply to.
          const part = prepared.quickReply?.partId
            ? await session.quickReply(targetId, {
                clientId: prepared.id,
                partId: prepared.quickReply.partId,
                replyId: prepared.quickReply.replyId,
                text: prepared.text,
              })
            : await session.reply(targetId, message);
          markSent(targetId);
          if (alive.current) setConfirmed((previous) => [...previous, part]);
        } else {
          if (!open)
            throw new OneKeyLocalError('Support composer is unavailable');
          const conversation = await session.createConversation({
            message,
            open,
            quickReplyId: prepared.quickReply?.replyId,
          });
          markSent(conversation.id);
          acceptConversation(conversation);
        }
        if (alive.current) {
          setPending(undefined);
          // A refresh failure must not turn an acknowledged send into a retry.
          void refreshConversation();
        }
      } catch {
        if (alive.current) {
          if (prepared.contextId && !currentId)
            setLostCards((previous) => [...previous, prepared]);
          // A poll may already have acknowledged this UUID while the original
          // request was timing out. Never resurrect its failed placeholder.
          setPending((previous) => {
            if (previous?.id !== prepared.id) return previous;
            // The card shows its own failure.
            return prepared.contextId
              ? undefined
              : { ...prepared, status: 'failed' };
          });
          void refreshConversation();
        }
      } finally {
        sending.current = false;
        releaseLogs?.(sentTo);
        // However it ended, also after the page closed or the app locked.
        if (prepared.contextId)
          updateSupportContext(prepared.contextId, { status: 'failed' });
      }
    },
    [
      active,
      session,
      conversationId,
      ongoing,
      unresolved,
      open,
      acceptConversation,
      refreshConversation,
      followLatest,
      repliesBlocked,
      supportContext,
      contextStatus,
      route.logs,
      navigation,
      pageKey,
      startLogs,
    ],
  );
  const pickImage = useCallback(async () => {
    try {
      const selected = await pickSupportImage();
      if (!selected) return;
      if (!alive.current) {
        await cleanSupportImage(selected.path);
        return;
      }
      pickedFiles.current.add(selected.path);
      if (selected.size > 20 * 1024 * 1024)
        throw new OneKeyLocalError('Image is too large');
      setImage(selected);
      setActionFailed(false);
    } catch {
      if (alive.current) setActionFailed(true);
    }
  }, []);
  const sendDraft = useCallback(
    (text: string) => {
      if ((!text.trim() && !image) || !canReply || busy || sending.current)
        return false;
      setImage(undefined);
      void send({ id: generateUUID(), text, image, status: 'sending' });
      return true;
    },
    [image, canReply, busy, send],
  );
  const allowContext = () => {
    if (!supportContext || !canReply || busy) return;
    // Only what the card shows: without the option, no logs.
    updateSupportContext(supportContext.id, {
      logs: supportContext.logs && !pendingLogs ? 'allowed' : undefined,
    });
    void send({
      id: supportContext.clientId,
      contextId: supportContext.id,
      createdAt: supportContext.createdAt,
      text: supportContext.text,
      status: supportContext.attempted ? 'failed' : 'sending',
    });
  };
  const contextRequest =
    supportContext &&
    contextStatus &&
    !contextPart &&
    (current || !initialLoading)
      ? { ...supportContext, status: contextStatus }
      : undefined;
  const contextRequestId = contextRequest?.id;
  useEffect(() => {
    if (contextRequestId) followLatest();
  }, [contextRequestId, followLatest]);
  // The conversation that is open takes no message any more: find another one.
  const needsConversation =
    repliesBlocked && contextRequest?.status === 'waiting';
  useEffect(() => {
    if (needsConversation) navigation.setParams({ conversationId: undefined });
  }, [navigation, needsConversation]);
  const contextAction =
    supportContext?.status === 'dismissed'
      ? {
          label: intl.formatMessage({
            id: ETranslations.support_context_send_details__action,
          }),
          onPress: () => {
            restoreSupportContext(supportContext.id);
            followLatest();
          },
        }
      : undefined;
  const contextCard = contextRequest ? (
    <SupportContextRequest
      context={contextRequest.context}
      status={contextRequest.status}
      disabled={!canReply || busy}
      logs={
        pendingLogs ? null : (
          <SupportLogsOption
            checked={!!contextRequest.logs}
            disabled={contextRequest.status === 'sending'}
            onChange={(checked) =>
              updateSupportContext(contextRequest.id, {
                logs: checked ? 'ticked' : undefined,
              })
            }
          />
        )
      }
      onExpand={stopFollowing}
      onAllow={allowContext}
      onDecline={() =>
        updateSupportContext(contextRequest.id, { status: 'dismissed' })
      }
    />
  ) : null;
  const showLogsRequest = (logs: boolean) =>
    navigation.setParams({ logs: logs || undefined });
  const addLogs = () => {
    if (uploadsLogsInTab()) {
      startLogs(conversationId);
      return;
    }
    showLogsRequest(true);
    followLatest();
  };
  const logsCard =
    asksForLogs && !initialLoading ? (
      <SupportLogsRequest
        disabled={!canReply || busy}
        onAllow={() => {
          showLogsRequest(false);
          startLogs(conversationId);
          followLatest();
        }}
        onDecline={() => showLogsRequest(false)}
      />
    ) : null;
  const card = contextCard ?? logsCard;
  const removeImage = useCallback(() => setImage(undefined), []);
  const footer = (
    <YStack gap="$3" py="$3">
      {!conversationId && open?.suggestionPrompt ? (
        <SizableText size="$bodyLg">{open.suggestionPrompt}</SizableText>
      ) : null}
      {!conversationId && open?.canCreateConversation ? (
        <XStack flexWrap="wrap" gap="$2">
          {open.suggestions.map((suggestion) => (
            <Button
              key={suggestion.id}
              testID={`support-suggestion-${suggestion.id}`}
              disabled={!active || busy}
              onPress={() => {
                void send({
                  id: generateUUID(),
                  text: suggestion.text,
                  quickReply: { partId: '', replyId: suggestion.id },
                  status: 'sending',
                });
              }}
            >
              {suggestion.text}
            </Button>
          ))}
        </XStack>
      ) : null}
      {resource.failed ? (
        <SupportError
          retry={() => {
            void refreshConversation();
          }}
        />
      ) : null}
      {sessionError ? <SupportError retry={sessionError} /> : null}
      {pending && !pending.contextId ? (
        <YStack
          alignSelf="flex-end"
          maxWidth="90%"
          gap="$2"
          testID="support-pending-message"
        >
          {/* Drawn like the user's sent bubbles. */}
          <YStack
            bg="$bgInverse"
            px="$3.5"
            py="$2.5"
            borderRadius={18}
            borderCurve="continuous"
            gap="$2"
          >
            {pending.text ? (
              <SizableText selectable size="$bodyLg" color="$textInverse">
                {pending.text}
              </SizableText>
            ) : null}
            {pending.image ? (
              <Image
                source={{ uri: pending.image.path }}
                cachePolicy="none"
                width={160}
                height={120}
                resizeMode="contain"
              />
            ) : null}
          </YStack>
          {pending.status === 'sending' ? (
            // Sits where the time goes once the message is accepted.
            <XStack alignSelf="flex-end" h={16} pr="$1" alignItems="center">
              <Spinner size="small" />
            </XStack>
          ) : (
            <XStack gap="$2">
              <Button
                testID="support-retry-send"
                size="small"
                onPress={() => {
                  void send(pending);
                }}
              >
                {intl.formatMessage({ id: ETranslations.global_retry })}
              </Button>
              <Button
                testID="support-discard-send"
                size="small"
                variant="tertiary"
                onPress={() => {
                  composer.current?.restoreText(pending.text);
                  setImage(pending.image);
                  setPending(undefined);
                }}
              >
                {intl.formatMessage({ id: ETranslations.global_cancel })}
              </Button>
            </XStack>
          )}
        </YStack>
      ) : null}
      {pendingLogs ? (
        // Always last, as the message will be. A sent one stands here after
        // the one above it, without the space of this footer.
        <YStack mt={parts.length && !pending ? '$-3' : undefined}>
          <SupportLogsBubble job={pendingLogs} />
        </YStack>
      ) : null}
      {card}
    </YStack>
  );
  let emptyState: ReactElement | undefined;
  if (initialLoading) {
    emptyState = (
      <YStack
        testID="support-chat-skeleton"
        {...(conversationId ? undefined : INTRO_CENTERED_STYLE)}
      >
        {conversationId ? (
          MESSAGE_PLACEHOLDERS.map((placeholder, index) => (
            <MessagePartSkeleton key={index} {...placeholder} />
          ))
        ) : (
          // The same box and place as the welcome below.
          <YStack alignItems="center" gap="$4" pt="$4" pb="$8">
            <Skeleton w={48} h={48} radius="round" />
            <Skeleton.HeadingMd w={200} maxWidth="100%" />
          </YStack>
        )}
      </YStack>
    );
  } else if (resource.loading) {
    emptyState = (
      <View>
        <Spinner />
      </View>
    );
  }
  return (
    <Page>
      <Page.Body>
        <YStack flex={1} bg="$bgApp">
          <SupportPageHeader headerTitle={renderHeaderTitle} />
          <FlatList
            testID="support-chat-messages"
            ref={list}
            data={parts}
            ListHeaderComponent={
              !conversationId &&
              open &&
              (isPrime ||
                open.header.avatars.length ||
                introText ||
                open.notice) ? (
                // A new conversation opens on the team greeting you: their
                // faces, the welcome and any notice, centered above the
                // composer's first message.
                <YStack
                  testID="support-chat-intro"
                  alignItems="center"
                  gap="$4"
                  pt="$4"
                  pb={card ? '$3' : '$8'}
                  px="$4"
                >
                  {open?.header.avatars.length ? (
                    <SupportAvatars avatars={open.header.avatars} size={48} />
                  ) : null}
                  {introText || open?.notice ? (
                    <YStack alignItems="center" gap="$1" maxWidth={320}>
                      {introText ? (
                        <SizableText size="$headingMd" textAlign="center">
                          {introText}
                        </SizableText>
                      ) : null}
                      {open.notice ? (
                        <SizableText
                          size="$bodyMd"
                          color="$textSubdued"
                          textAlign="center"
                        >
                          {open.notice}
                        </SizableText>
                      ) : null}
                    </YStack>
                  ) : null}
                  {isPrime ? (
                    <SupportPrimeNote
                      testID="support-chat-prime-note"
                      variant="chip"
                    />
                  ) : null}
                </YStack>
              ) : undefined
            }
            keyExtractor={(part) => part.id}
            contentContainerStyle={{
              paddingHorizontal: 16,
              paddingTop: 24,
              paddingBottom: 8,
              flexGrow: 1,
              // The greeting and the card under it read as one group.
              justifyContent:
                card && !parts.length && (!pending || pending.contextId)
                  ? 'center'
                  : undefined,
            }}
            // Until the first message the greeting sits in the middle of the
            // empty thread, a little above center.
            ListHeaderComponentStyle={
              parts.length || pending || pendingLogs || card
                ? undefined
                : INTRO_CENTERED_STYLE
            }
            keyboardShouldPersistTaps="handled"
            {...scrollProps}
            ListEmptyComponent={emptyState}
            ListFooterComponent={footer}
            renderItem={({ item, index }) => {
              const previous = parts[index - 1];
              const next = parts[index + 1];
              const isSameGroup = (other?: IIntercomPart) =>
                !!other &&
                // Its time tells when the logs went out, not the text above.
                !isLogsPart(item) &&
                !isLogsPart(other) &&
                other.author === item.author &&
                other.isAdmin === item.isAdmin &&
                Math.abs(other.createdAt - item.createdAt) < 120;
              const date = new Date(item.createdAt * 1000);
              const showDate =
                item.createdAt &&
                (!previous ||
                  new Date(previous.createdAt * 1000).toDateString() !==
                    date.toDateString());
              return (
                <YStack>
                  {showDate ? (
                    <SizableText
                      textAlign="center"
                      size="$bodySm"
                      color="$textSubdued"
                      pb="$5"
                    >
                      {formatRelativeDate(date)}
                    </SizableText>
                  ) : null}
                  <MessagePart
                    part={item}
                    firstInGroup={!isSameGroup(previous)}
                    lastInGroup={!isSameGroup(next)}
                    disabled={busy || !active}
                    onExpand={stopFollowing}
                    onFormSubmit={async (partId, identifier, value) => {
                      if (!session || !conversationId) return false;
                      await session.submitForm(conversationId, {
                        partId,
                        identifier,
                        value,
                      });
                      return !!(await resource.refreshData());
                    }}
                    onQuickReply={
                      conversationId &&
                      index === parts.length - 1 &&
                      !repliesBlocked
                        ? (partId, replyId, text) => {
                            void send({
                              id: generateUUID(),
                              text,
                              quickReply: { partId, replyId },
                              status: 'sending',
                            });
                          }
                        : undefined
                    }
                  />
                </YStack>
              );
            }}
          />
          <Page.Footer>
            <SupportComposer
              ref={composer}
              editable={canReply}
              busy={busy}
              placeholder={current?.placeholder || open?.composerPlaceholder}
              image={image}
              failed={actionFailed}
              onPickImage={pickImage}
              onRemoveImage={removeImage}
              contextAction={contextAction}
              onAddLogs={pendingLogs || card ? undefined : addLogs}
              onSend={sendDraft}
            />
          </Page.Footer>
        </YStack>
      </Page.Body>
    </Page>
  );
}

function SupportConversationRoute(props: ISupportSessionProps) {
  const [identity, setIdentity] = useState<{
    routeId?: string;
    createdId?: string;
    key: number;
  }>({ routeId: props.route.conversationId, key: 0 });
  const onCreated = useCallback((id: string) => {
    setIdentity((previous) => ({ ...previous, createdId: id }));
  }, []);
  if (identity.routeId !== props.route.conversationId) {
    const promoted =
      identity.createdId !== undefined &&
      identity.createdId === props.route.conversationId;
    setIdentity({
      routeId: props.route.conversationId,
      key: promoted ? identity.key : identity.key + 1,
    });
  }
  return (
    <SupportConversationContent
      key={identity.key}
      {...props}
      onCreated={onCreated}
    />
  );
}

export default function SupportConversation() {
  // Here, and not inside the session, which starts anew after an app lock.
  const { composeId } =
    useRoute<RouteProp<IIntercomParamList, EIntercomRoutes.Conversation>>()
      .params;
  useEffect(
    () => () => {
      if (composeId) leaveSupportContext(composeId);
    },
    [composeId],
  );
  return (
    <SupportSessionBoundary>
      {(props) => <SupportConversationRoute {...props} />}
    </SupportSessionBoundary>
  );
}
