/**
 * Formats the booking form's stored IST HH:mm value for customer-facing text.
 * The value is already an IST wall-clock time, so this intentionally performs
 * no timezone conversion.
 */
export const formatTime12Hour = (time: string): string => {
  const match = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(time);
  if (!match) return time;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return time;

  const period = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 || 12;
  return `${String(displayHours).padStart(2, '0')}:${match[2]} ${period}`;
};
