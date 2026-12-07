import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactElement, ReactNode, Ref } from 'react';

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
  Stack,
  TextArea,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type {
  IActionListItemProps,
  IModalNavigationProp,
} from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { intercomMessageBlocks } from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerModels';
import type {
  IIntercomBlock,
  IIntercomConversation,
  IIntercomMessengerSession,
  IIntercomPart,
  IIntercomImage as IPickedImage,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';
import { uploadIntercomImage } from '@onekeyhq/shared/src/modules3rdParty/intercom/upload';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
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

import { MessagePart, MessagePartSkeleton } from '../components/MessagePart';
import { SupportAvatars } from '../components/SupportAvatar';
import { SupportError } from '../components/SupportError';
import { SupportErrorAttachment } from '../components/SupportErrorAttachment';
import { SupportLogStatusBar } from '../components/SupportLogStatusBar';
import { SupportSessionBoundary } from '../components/SupportSessionBoundary';
import { useSupportAutoScroll } from '../hooks/useSupportAutoScroll';
import { useSupportResource } from '../hooks/useSupportResource';
import {
  bindSupportLogConversation,
  isSupportLogActive,
  removeSupportLog,
  useSupportLogJob,
} from '../supportLog/supportLogJobs';
import {
  type ISupportErrorContext,
  attachSupportLogs,
  claimSupportComposeUpload,
  deleteSupportCompose,
  getSupportCompose,
} from '../supportLog/supportRequest';
import { cleanSupportImage, pickSupportImage } from '../utils/pickSupportImage';

import type { ISupportSessionProps } from '../components/SupportSessionBoundary';

type IOutgoing = {
  id: string;
  createdAt?: number;
  text: string;
  image?: IPickedImage;
  // Kept off `text` so a failed send can put the card back on the composer.
  errorAttachment?: ISupportErrorContext;
  blocks?: IIntercomBlock[];
  quickReply?: { partId: string; replyId: string };
  status: 'sending' | 'failed';
};

// Stands in for an existing thread, which has bubbles from both sides.
const MESSAGE_PLACEHOLDERS = [
  { isAdmin: true, width: 220 },
  { isAdmin: false, width: 160 },
  { isAdmin: true, width: 260 },
];

async function findCreatedConversation(
  session: IIntercomMessengerSession,
  outgoing: IOutgoing,
) {
  const matches = (conversation: IIntercomConversation) =>
    conversation.parts.some((part) => part.clientId === outgoing.id);
  let inbox = await session.listConversations();
  const visited = new Set<string>();
  for (;;) {
    for (const conversation of inbox.conversations) {
      if (matches(conversation)) return conversation;
      // The inbox may contain only the latest admin reply. Fetch recent threads
      // to find the original client UUID without ever replaying the write.
      if (
        !conversation.updatedAt ||
        conversation.updatedAt >= (outgoing.createdAt ?? 0)
      ) {
        const full = await session.getConversation(conversation.id);
        if (matches(full)) return full;
      }
    }
    if (
      !inbox.hasMore ||
      (inbox.conversations.length > 0 &&
        inbox.conversations.every(
          (conversation) =>
            conversation.updatedAt > 0 &&
            conversation.updatedAt < (outgoing.createdAt ?? 0),
        ))
    )
      return undefined;
    let cursor: string | undefined;
    if (inbox.nextPage !== undefined) cursor = `page:${inbox.nextPage}`;
    else if (inbox.before !== undefined) cursor = `before:${inbox.before}`;
    // An incomplete or looping scan must never authorize another creation.
    if (!cursor || visited.has(cursor))
      throw new OneKeyLocalError('Support conversation recovery is incomplete');
    visited.add(cursor);
    inbox = await session.listConversations(inbox);
  }
}

// A tablet browser that requests the desktop site sends a desktop user agent,
// so only its primary pointer tells that typing happens on screen.
const isTouchFirst = () =>
  globalThis.matchMedia?.('(pointer: coarse)')?.matches ?? false;

type ISupportComposerHandle = { setText: (text: string) => void };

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
  placeholder,
  initialDraft,
  image,
  failed,
  statusBar,
  attachment,
  onPickImage,
  onAttachLogs,
  attachLogsDisabled,
  onRemoveImage,
  onSend,
}: {
  ref: Ref<ISupportComposerHandle>;
  editable: boolean;
  placeholder?: string;
  initialDraft?: string;
  image?: IPickedImage;
  failed: boolean;
  // Diagnostic log upload state, shown above the field.
  statusBar?: ReactNode;
  // Error details that go out with the next message.
  attachment?: ReactNode;
  onPickImage: () => Promise<void>;
  onAttachLogs?: (draft: string) => void;
  attachLogsDisabled?: boolean;
  onRemoveImage: () => void;
  // True when the message was taken and the draft can be cleared.
  onSend: (text: string) => boolean;
}) {
  const intl = useIntl();
  const [draft, setDraft] = useState(initialDraft ?? '');
  const [focused, setFocused] = useState(false);
  const composition = useImeCompositionLock();
  useImperativeHandle(ref, () => ({ setText: setDraft }), []);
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
  const addItems: IActionListItemProps[] = [
    {
      testID: 'support-add-image',
      icon: 'ImageMountainsOutline',
      label: intl.formatMessage({ id: ETranslations.scan_select_a_photo }),
      onPress: (close) => {
        close();
        void onPickImage();
      },
    },
  ];
  if (onAttachLogs) {
    addItems.push({
      testID: 'support-add-logs',
      icon: 'FileTextOutline',
      label: intl.formatMessage({
        id: ETranslations.support_diagnostic_logs__action,
      }),
      description: intl.formatMessage({
        id: ETranslations.support_diagnostic_logs__desc,
      }),
      disabled: attachLogsDisabled,
      onPress: (close) => {
        close();
        onAttachLogs(draft);
      },
    });
  }
  return (
    <YStack px="$3" pb="$3" pt="$2" bg="$bgApp">
      {statusBar ? <Stack pb="$2">{statusBar}</Stack> : null}
      {failed ? (
        <SizableText px="$5" color="$textCritical">
          {intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          })}
        </SizableText>
      ) : null}
      <YStack
        testID="support-composer"
        borderWidth={1.5}
        borderColor={focused ? '$borderActive' : '$borderStrong'}
        borderRadius={20}
        bg="$bgApp"
        overflow="hidden"
      >
        {attachment ? (
          <Stack px="$3" pt="$3">
            {attachment}
          </Stack>
        ) : null}
        {image ? (
          <XStack px="$3" pt="$3" gap="$3" alignItems="center">
            <Image
              source={{ uri: image.path }}
              cachePolicy="none"
              width={64}
              height={64}
              resizeMode="contain"
            />
            <IconButton
              testID="support-remove-image"
              icon="CrossedLargeOutline"
              accessibilityLabel={intl.formatMessage({
                id: ETranslations.global_cancel,
              })}
              onPress={onRemoveImage}
            />
          </XStack>
        ) : null}
        <TextArea
          testID="support-message-input"
          accessibilityLabel={intl.formatMessage({
            id: ETranslations.global_contact_us,
          })}
          minHeight={64}
          maxHeight={140}
          numberOfLines={2}
          borderWidth={0}
          borderRadius={0}
          bg="transparent"
          px="$5"
          pt="$4"
          pb="$2"
          // The outline reset is web-only. On Android a focus style drops the
          // field's padding while it is focused.
          focusStyle={platformEnv.isNative ? undefined : { outlineWidth: 0 }}
          maxLength={10_000}
          value={draft}
          onChangeText={setDraft}
          {...keyboardProps}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          editable={editable}
          placeholder={placeholder}
        />
        <XStack
          px="$2"
          pb="$2"
          alignItems="center"
          justifyContent="space-between"
        >
          {/* Mirrors the send button: a tertiary variant has no background
              and a negative margin that pulls it into the corner. */}
          <ActionList
            title={intl.formatMessage({ id: ETranslations.global_add })}
            disabled={!editable}
            items={addItems}
            renderTrigger={
              <IconButton
                testID="support-add"
                icon="PlusLargeOutline"
                accessibilityLabel={intl.formatMessage({
                  id: ETranslations.global_add,
                })}
                borderRadius={18}
                width={36}
                height={36}
                ml="$0.5"
                disabled={!editable}
              />
            }
          />
          <IconButton
            testID="support-send"
            icon="ArrowTopOutline"
            accessibilityLabel={intl.formatMessage({
              id: ETranslations.global_send,
            })}
            variant="primary"
            borderRadius={18}
            width={36}
            height={36}
            mr="$0.5"
            disabled={!editable || (!draft.trim() && !image)}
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
  const navigation =
    useAppNavigation<IModalNavigationProp<IIntercomParamList>>();
  const [conversationId, setConversationId] = useState(route.conversationId);
  const load = useCallback(async () => {
    if (!session) throw new OneKeyLocalError('Support session is unavailable');
    if (conversationId) {
      const conversation = await session.getConversation(conversationId);
      return { conversation, open: undefined };
    }
    return {
      conversation: undefined,
      open: await session.getOpen(),
    };
  }, [session, conversationId]);
  const resource = useSupportResource(load, active, !!conversationId);
  const refreshConversation = resource.refresh;
  // Placeholders cover only the first answer; later retries keep the screen.
  const initialLoading = !sessionError && !resource.settled;
  const composer = useRef<ISupportComposerHandle>(null);
  const { composeId } = route;
  const compose = useMemo(() => getSupportCompose(composeId), [composeId]);
  useEffect(() => () => deleteSupportCompose(composeId), [composeId]);
  const [handoffPhoto] = useState(() => compose?.photo);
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
  const { scrollProps, followLatest } = useSupportAutoScroll(list, active);
  const [errorContext, setErrorContext] = useState(compose?.errorContext);
  // The upload this screen started before its conversation existed.
  const [logJobId, setLogJobId] = useState<string>();
  const logJobIdRef = useRef(logJobId);
  logJobIdRef.current = logJobId;
  const conversationIdRef = useRef(conversationId);
  conversationIdRef.current = conversationId;
  // Set once createConversation is in flight, so leaving the screen does not
  // drop the log job before the receipt can bind it.
  const creationSubmittedRef = useRef(false);
  const logJob = useSupportLogJob({ jobId: logJobId, conversationId });
  useEffect(() => {
    alive.current = true;
    const files = pickedFiles.current;
    if (handoffPhoto) {
      const path = URL.createObjectURL(handoffPhoto.blob);
      files.add(path);
      setImage({ ...handoffPhoto, path });
    }
    return () => {
      alive.current = false;
      uploadController.current?.abort();
      for (const path of files)
        void cleanSupportImage(path).catch(() => undefined);
      // Leaving before the first message is submitted abandons the request,
      // so its upload stops too. A submitted create keeps the job until the
      // receipt binds it. A created conversation keeps its upload running.
      if (
        !conversationIdRef.current &&
        !creationSubmittedRef.current &&
        logJobIdRef.current
      ) {
        removeSupportLog(logJobIdRef.current);
      }
    };
  }, [handoffPhoto]);
  useEffect(() => {
    if (logJob?.stage !== 'sent') return;
    removeSupportLog(logJob.id);
    // The log ID arrives as a new part of the conversation.
    void refreshConversation();
  }, [logJob, refreshConversation]);
  const current =
    resource.data?.conversation ??
    (createdConversation?.id === conversationId
      ? createdConversation
      : undefined);
  const open = resource.data?.open;
  const acceptConversation = useCallback(
    (conversation: IIntercomConversation) => {
      // Bind even after the screen unmounts: the receipt can arrive later.
      if (logJobIdRef.current) {
        bindSupportLogConversation(logJobIdRef.current, conversation.id);
      }
      conversationIdRef.current = conversation.id;
      if (!alive.current) return;
      setCreatedConversation(conversation);
      setConfirmed(conversation.parts);
      setConversationId(conversation.id);
      setPending(undefined);
      onCreated(conversation.id);
      navigation.setParams({ conversationId: conversation.id });
    },
    [navigation, onCreated],
  );
  const recoverCreation = useCallback(async () => {
    if (!session || !pending) return undefined;
    return findCreatedConversation(session, pending);
  }, [session, pending]);
  const recovery = useSupportResource(
    recoverCreation,
    active && !conversationId && pending?.status === 'failed',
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
  const parts = useMemo(() => {
    const all = new Map<string, IIntercomPart>();
    for (const part of [
      ...(current?.parts ?? open?.initialParts ?? []),
      ...confirmed,
    ]) {
      if (!all.has(part.id)) all.set(part.id, part);
    }
    return Array.from(all.values()).toSorted(
      (a, b) => a.createdAt - b.createdAt,
    );
  }, [current, open, confirmed]);
  useEffect(() => {
    setPending((previous) =>
      previous && parts.some((part) => part.clientId === previous.id)
        ? undefined
        : previous,
    );
  }, [parts]);
  const canReply =
    active && (current?.canReply ?? open?.canWriteMessage ?? false);
  useEffect(() => {
    if (!canReply) return;
    const jobId = claimSupportComposeUpload(composeId);
    if (jobId) {
      logJobIdRef.current = jobId;
      setLogJobId(jobId);
    }
  }, [canReply, composeId]);
  const repliesBlocked = current?.repliesBlocked ?? false;
  const header = current?.header ?? open?.header;
  // A conversation just created already has its header from the receipt, even
  // though its first read is still pending.
  const headerLoading = initialLoading && !header;
  const renderHeaderTitle = useCallback(
    () =>
      headerLoading ? (
        <XStack
          testID="support-chat-header-skeleton"
          gap="$2.5"
          alignItems="center"
        >
          <Skeleton w={28} h={28} radius="round" />
          <Skeleton.HeadingMd />
        </XStack>
      ) : (
        <XStack gap="$2.5" alignItems="center" maxWidth={240}>
          {header?.avatars.length ? (
            <SupportAvatars avatars={header.avatars} size={28} />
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
    [header, headerLoading],
  );
  const send = useCallback(
    async (outgoing: IOutgoing) => {
      if (!session || sending.current || !active) return;
      // A closed conversation rejects quick replies as well as typed ones.
      if (outgoing.quickReply && repliesBlocked) return;
      sending.current = true;
      let prepared: IOutgoing = {
        ...outgoing,
        createdAt: outgoing.createdAt ?? Math.floor(Date.now() / 1000),
      };
      setPending({ ...prepared, status: 'sending' });
      followLatest();
      try {
        await session.assertCurrent();
        if (!alive.current) return;
        if (outgoing.status === 'failed') {
          const accepted = conversationId
            ? await session.getConversation(conversationId)
            : await findCreatedConversation(session, outgoing);
          if (accepted?.parts.some((part) => part.clientId === outgoing.id)) {
            if (alive.current) {
              if (conversationId) {
                setConfirmed(accepted.parts);
                setPending(undefined);
              } else acceptConversation(accepted);
            }
            return;
          }
          if (!alive.current) return;
        }
        const messageText = [
          prepared.text,
          prepared.errorAttachment?.diagnosticText,
        ]
          .filter(Boolean)
          .join('\n\n');
        let blocks =
          prepared.blocks ??
          (messageText.trim() ? intercomMessageBlocks(messageText) : []);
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
        if (conversationId) {
          const part = prepared.quickReply
            ? await session.quickReply(conversationId, {
                clientId: prepared.id,
                partId: prepared.quickReply.partId,
                replyId: prepared.quickReply.replyId,
                text: prepared.text,
              })
            : await session.reply(conversationId, message);
          if (alive.current) setConfirmed((previous) => [...previous, part]);
        } else {
          if (!open)
            throw new OneKeyLocalError('Support composer is unavailable');
          creationSubmittedRef.current = true;
          let conversation: IIntercomConversation;
          try {
            conversation = await session.createConversation({
              message,
              open,
              quickReplyId: prepared.quickReply?.replyId,
            });
          } catch (error) {
            if (logJobIdRef.current && !conversationIdRef.current) {
              if (!alive.current) {
                removeSupportLog(logJobIdRef.current);
              } else {
                // The screen is still here, so a later leave can drop the job.
                creationSubmittedRef.current = false;
              }
            }
            throw error;
          }
          acceptConversation(conversation);
        }
        if (alive.current) {
          setPending(undefined);
          // A refresh failure must not turn an acknowledged send into a retry.
          void refreshConversation();
        }
      } catch {
        if (alive.current) {
          // A poll may already have acknowledged this UUID while the original
          // request was timing out. Never resurrect its failed placeholder.
          setPending((previous) =>
            previous?.id === prepared.id
              ? { ...prepared, status: 'failed' }
              : previous,
          );
          void refreshConversation();
        }
      } finally {
        sending.current = false;
      }
    },
    [
      active,
      session,
      conversationId,
      open,
      acceptConversation,
      refreshConversation,
      followLatest,
      repliesBlocked,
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
      if ((!text.trim() && !image) || !canReply || pending || sending.current)
        return false;
      setImage(undefined);
      // A photo with no typed text leaves the card in place. Details ride
      // with the first text message, and stay separate so a failed send can
      // put the card back.
      const errorAttachment =
        text.trim() && errorContext ? errorContext : undefined;
      if (errorAttachment) setErrorContext(undefined);
      void send({
        id: generateUUID(),
        text,
        image,
        errorAttachment,
        status: 'sending',
      });
      return true;
    },
    [image, canReply, pending, send, errorContext],
  );
  const removeImage = useCallback(() => setImage(undefined), []);
  const attachLogs = useCallback(
    (draft: string) => {
      void attachSupportLogs({
        intl,
        ownerUserId: route.userId,
        conversationId,
        requestId: route.requestId,
        errorContext,
        draft,
        image,
      }).then((jobId) => {
        // A new conversation binds the upload when its first message lands.
        // The extension popup hands the upload off and returns no job id.
        if (!jobId || conversationId || !alive.current) return;
        if (logJobIdRef.current) removeSupportLog(logJobIdRef.current);
        setLogJobId(jobId);
      });
    },
    [intl, route.userId, route.requestId, conversationId, errorContext, image],
  );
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
              disabled={!active || !!pending}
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
      {pending ? (
        <YStack
          alignSelf="flex-end"
          maxWidth="90%"
          gap="$2"
          testID="support-pending-message"
        >
          <YStack bg="$bgInverse" px="$4" py="$3" borderRadius={20} gap="$2">
            {pending.text || pending.errorAttachment ? (
              <SizableText selectable size="$bodyLg" color="$textInverse">
                {[pending.text, pending.errorAttachment?.diagnosticText]
                  .filter(Boolean)
                  .join('\n\n')}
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
            <Spinner />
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
                  composer.current?.setText(pending.text);
                  setImage(pending.image);
                  if (pending.errorAttachment)
                    setErrorContext(pending.errorAttachment);
                  setPending(undefined);
                }}
              >
                {intl.formatMessage({ id: ETranslations.global_cancel })}
              </Button>
            </XStack>
          )}
        </YStack>
      ) : null}
    </YStack>
  );
  let emptyState: ReactElement | undefined;
  if (initialLoading) {
    emptyState = (
      <YStack testID="support-chat-skeleton">
        {conversationId ? (
          MESSAGE_PLACEHOLDERS.map((placeholder, index) => (
            <MessagePartSkeleton key={index} {...placeholder} />
          ))
        ) : (
          // A new conversation opens with a line of welcome text, not a bubble.
          <Skeleton.BodyMd w={240} maxWidth="100%" />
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
          <Page.Header headerTitle={renderHeaderTitle} />
          <FlatList
            testID="support-chat-messages"
            ref={list}
            data={parts}
            ListHeaderComponent={
              !conversationId && (open?.welcome || open?.notice) ? (
                <YStack gap="$2" pb="$4">
                  {open.welcome ? (
                    <SizableText color="$textSubdued">
                      {open.welcome}
                    </SizableText>
                  ) : null}
                  {open.notice ? (
                    <SizableText color="$textSubdued">
                      {open.notice}
                    </SizableText>
                  ) : null}
                </YStack>
              ) : undefined
            }
            keyExtractor={(part) => part.id}
            contentContainerStyle={{
              paddingHorizontal: 16,
              paddingTop: 24,
              paddingBottom: 8,
            }}
            keyboardShouldPersistTaps="handled"
            {...scrollProps}
            ListEmptyComponent={emptyState}
            ListFooterComponent={footer}
            renderItem={({ item, index }) => {
              const previous = parts[index - 1];
              const next = parts[index + 1];
              const isSameGroup = (other?: IIntercomPart) =>
                !!other &&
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
                    disabled={!!pending || !active}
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
              editable={canReply && !pending}
              placeholder={current?.placeholder || open?.composerPlaceholder}
              initialDraft={compose?.draft}
              image={image}
              failed={actionFailed}
              statusBar={logJob ? <SupportLogStatusBar job={logJob} /> : null}
              attachment={
                errorContext ? (
                  <SupportErrorAttachment
                    errorContext={errorContext}
                    onRemove={() => setErrorContext(undefined)}
                  />
                ) : null
              }
              onPickImage={pickImage}
              onAttachLogs={canReply ? attachLogs : undefined}
              attachLogsDisabled={isSupportLogActive(logJob)}
              onRemoveImage={removeImage}
              onSend={sendDraft}
            />
          </Page.Footer>
        </YStack>
      </Page.Body>
    </Page>
  );
}

function SupportConversationRoute(props: ISupportSessionProps) {
  // A new compose reuses this screen when conversationId is still empty.
  // Key the draft by composeId so that open rebuilds the card and upload.
  const routeIdentity =
    props.route.conversationId ?? props.route.composeId ?? '';
  const [identity, setIdentity] = useState<{
    routeId?: string;
    createdId?: string;
    key: number;
  }>({ routeId: routeIdentity, key: 0 });
  const onCreated = useCallback((id: string) => {
    setIdentity((previous) => ({ ...previous, createdId: id }));
  }, []);
  if (identity.routeId !== routeIdentity) {
    const promoted =
      identity.createdId !== undefined &&
      identity.createdId === props.route.conversationId;
    setIdentity({
      routeId: routeIdentity,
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
  return (
    <SupportSessionBoundary>
      {(props) => <SupportConversationRoute {...props} />}
    </SupportSessionBoundary>
  );
}
