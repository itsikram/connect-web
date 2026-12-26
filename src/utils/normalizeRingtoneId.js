export const normalizeRingtoneId = (ringtoneId) => {
    const id = Number(ringtoneId);
    // The ringtones that exist (config/ringtones.json; the server and the app
    // have the same five). Anything else rings with the default.
    return Number.isInteger(id) && id >= 1 && id <= 5 ? id : 1;
};
