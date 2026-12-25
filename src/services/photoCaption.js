// Captions written from the photos of a post. The photos are already uploaded,
// so only their addresses are sent; the server shows them to an AI model that
// can see them.
import api from "../api/api";

/** The server looks at this many photos of one post. */
export const MAX_CAPTION_PHOTOS = 4;
export const CAPTION_FAILED = "AI could not write a caption right now. Try again later.";

/** The caption; throws an Error whose message can be shown as it is. */
export const captionPhotos = async ({ urls, draft = "", feeling = "", location = "", language = "eng" }) => {
  let caption;
  try {
    const response = await api.post(
      "/ai-chat/photo-caption",
      { urls: urls.slice(0, MAX_CAPTION_PHOTOS), draft, feeling, location, language },
      { timeout: 90000 },
    );
    caption = response?.data?.caption;
  } catch (error) {
    const response = error?.response;
    if (!response) throw new Error("Could not reach Connect. Check your internet and try again.");
    // These answers are written for the person; others (a 404 page) are not.
    const message = [400, 413, 422, 429, 502].includes(response.status) && response.data?.message;
    throw new Error(typeof message === "string" && message ? message : CAPTION_FAILED);
  }
  if (typeof caption !== "string" || !caption.trim()) throw new Error(CAPTION_FAILED);
  return caption.trim();
};
