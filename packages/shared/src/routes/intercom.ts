export type IIntercomSupportRoute = {
  userId: string | null;
  requestId?: string;
  conversationId?: string;
  // Something to send that the page asks about (supportContextStore).
  // Only this id is in the route, never the contents.
  composeId?: string;
  // Shows the card that asks for diagnostic logs.
  logs?: boolean;
};

export enum EIntercomRoutes {
  Home = 'IntercomHome',
  Messages = 'IntercomMessages',
  Conversation = 'IntercomConversation',
  Help = 'IntercomHelp',
}

export type IIntercomParamList = {
  [EIntercomRoutes.Home]: IIntercomSupportRoute;
  [EIntercomRoutes.Messages]: IIntercomSupportRoute;
  [EIntercomRoutes.Conversation]: IIntercomSupportRoute;
  [EIntercomRoutes.Help]: IIntercomSupportRoute;
};
