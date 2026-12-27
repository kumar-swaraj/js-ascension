// How long until a time, as "23h 40m". Rounded up, so it never reads as nothing while there is still a wait.
export function until(time: number, now = Date.now()) {
  const minutes = Math.max(1, Math.ceil((time - now) / 60_000));
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export const dayAndTime = (time: number) => new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
