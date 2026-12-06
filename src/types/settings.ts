export interface UserSettings {
  defaultFollowUpPromptDays: number;
  contactsDisplayMode: "side_panel" | "modal";
  navigationDisplayMode: "side" | "top";
  addJobFormLayout: "long_form" | "stepped";
  addJobPresentation: "modal" | "page";
  visibleApplicationColumns: string[];
  enableDraggableColumnWidths: boolean;
  showFullJobTitles: boolean;
  rememberTableState: boolean;
  enableDeleteActiveApplications: boolean;
  enableNotificationBell: boolean;
  enableGroupedNotifications: boolean;
  includeUpcomingInterviewsInAttention: boolean;
  dueSoonDays: number;
  betaAnalyticsEnabled: boolean;
  enableQuickLocation: boolean;
  quickLocation: string;
  // IANA name such as "Asia/Singapore"; empty follows this device (#401).
  timeZone: string;
}

export interface NotificationState {
  dismissedNotificationIds: string[];
  lastOpenedAt?: string;
}
