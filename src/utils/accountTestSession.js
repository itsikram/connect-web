// Test helper: a session like the server's sign-in answer, with a readable token.
const base64Url = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const DAY = 24 * 60 * 60;

export const makeToken = (userId, { expiresIn = 30 * DAY, mark = "" } = {}) => {
  const now = Math.floor(Date.now() / 1000);
  return `${base64Url({ alg: "HS256" })}.${base64Url({ user_id: userId, iat: now, exp: now + expiresIn, mark })}.sig`;
};

export const makeSession = (id, firstName, options) => ({
  firstName,
  surname: "Test",
  user_id: `user-${id}`,
  profile: `profile-${id}`,
  accessToken: makeToken(`user-${id}`, options),
});
