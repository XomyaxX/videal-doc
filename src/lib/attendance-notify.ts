import { isAttendanceRequired, type AttendanceUser } from "./presence";

/**
 * Channels the product asked us to cover for Control attendance notices.
 * bell = in-app Notification (колокольчик), then notify() also fans out web push
 * and, for AHO/leaders only, a mail inbox copy. email = tickAttendanceMail / sendMailToUser.
 * telegram and max have no sender in this codebase; the same recipient gate applies
 * if one is added later.
 */
export const ATTENDANCE_NOTICE_CHANNELS = ["bell", "email", "push", "telegram", "max"] as const;
export type AttendanceNoticeChannel = (typeof ATTENDANCE_NOTICE_CHANNELS)[number];

export const ATTENDANCE_NOTICE_CHANNELS_IMPLEMENTED: readonly AttendanceNoticeChannel[] = [
  "bell",
  "email",
  "push",
];

export function attendanceNoticeAllowed(
  user: AttendanceUser,
  ymd: string,
  _channel: AttendanceNoticeChannel,
) {
  return isAttendanceRequired(user, ymd);
}

export function filterAttendanceNoticeRecipients<T extends AttendanceUser>(
  people: T[],
  ymd: string,
  channel: AttendanceNoticeChannel,
) {
  return people.filter((p) => attendanceNoticeAllowed(p, ymd, channel));
}

/** Mock-friendly dispatcher used by tests and as the contract for each channel. */
export function dispatchAttendanceNotices<T extends AttendanceUser>(
  people: T[],
  ymd: string,
  channel: AttendanceNoticeChannel,
  send: (channel: AttendanceNoticeChannel, user: T) => void,
) {
  const recipients = filterAttendanceNoticeRecipients(people, ymd, channel);
  for (const user of recipients) send(channel, user);
  return recipients;
}
