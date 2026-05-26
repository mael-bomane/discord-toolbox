// All Discord DOM selectors live here. When Discord redeploys with new
// hashed class names, this is the first file to look at — see README's
// "DOM Spec — fixing it after Discord redeploys" section.
//
// Convention: prefer `[class*="prefix__"]` (with trailing separator) over
// `[class*="prefix"]` to pin the leaf class and skip wrapper variants.

export const SEL = {
  appMount: "#app-mount",
  messagesOL: 'ol[data-list-id="chat-messages"]',
  messageItem: 'li[id^="chat-messages-"]',
  dataUserId: "[data-user-id]",
  linkCdn: 'a[href*="cdn.discordapp.com"]',
  linkMedia: 'a[href*="media.discordapp.net"]',
  anyImg: "img[src]",
  anyVideo: "video[src], video source[src]",
} as const;

/** Profiler-specific class-prefix selectors. */
export const PROFILER_SEL = {
  // Phase A — system-message detection
  systemMessageInner: '[class*="systemMessage" i]',
  systemMessageInnerAlt: '[class*="SystemMessage"]',
  messageHeader: "h3",
  messageContent: '[class*="messageContent"]',

  // Phase A / B — find user mention spans
  username: '[class*="username"]',

  // Phase B — popout & modal
  dialog: '[role="dialog"]',
  viewFullProfileBtn: '[aria-label="View Full Profile"]',
  profileModal: '[class*="user-profile-modal"]',

  // Phase B — profile field selectors
  displayName: '[class*="displayName__"]',
  handle: '[class*="userTagUsername__"]',
  memberSinceRow: '[class*="memberSince_"]',
  memberSinceWrapper: '[class*="memberSinceWrapper"]',
  roleName: '[class*="roleName_"]',
  connection: '[class*="connection__"]',
  platformIcon: '[class*="platformIcon__"]',
  accountNameText: '[class*="accountNameText__"]',
  accountName: '[class*="accountName__"]',
} as const;
