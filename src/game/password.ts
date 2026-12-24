// What the forms check before asking the server, which checks it all again.
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 200;
export const PASSWORD_HINT = `${PASSWORD_MIN} characters or more`;

// `field` is the box that is wrong, so the form can mark it.
export function newPasswordProblem(password: string, again: string): { field: 'password' | 'again'; message: string } | null {
  if (password.length < PASSWORD_MIN) return { field: 'password', message: `Use at least ${PASSWORD_MIN} characters for the password.` };
  if (password !== again) return { field: 'again', message: 'The two passwords do not match.' };
  return null;
}

// Moving focus into a box opens the keyboard on a touch screen, so only a mouse or trackpad gets it.
export const focusBox = (box: HTMLInputElement | null) => {
  if (window.matchMedia('(pointer: fine)').matches) box?.focus();
};
