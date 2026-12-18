export const UPDATE_LOCK = 'usage-limit-reached-app-update';
export const CHECK_DELAY = 60_000;
export const REPLY_TIMEOUT = 2_000;
export const UPDATE = {
  attempt: 'app-update:attempt',
  version: 'app-update:version',
  probe: 'app-update:probe',
  reserve: 'app-update:reserve',
} as const;

export function readReply(port: MessagePort): Promise<unknown> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), REPLY_TIMEOUT);
    port.onmessage = ({ data }) => {
      clearTimeout(timer);
      resolve(data);
    };
  });
}
