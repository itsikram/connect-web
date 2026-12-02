import {
  POST_CAPTION_MAX,
  WRITE_MODES,
  buildRewriteRequest,
  cleanRewrite,
  protectMentions,
  restoreMentions,
  rewritePostDraft,
  truncateCaption,
} from "./postWriter";

const tag = "@[Rahim Uddin](64f0c0ffee0000000000abcd)";

describe("postWriter", () => {
  test("every mode has a label, icon and instruction", () => {
    expect(WRITE_MODES.length).toBeGreaterThan(3);
    WRITE_MODES.forEach((mode) => {
      expect(mode.id && mode.label && mode.icon && mode.instruction).toBeTruthy();
    });
  });

  test("mentions survive a round trip, including repeats", () => {
    const draft = `Lunch with ${tag} today, thanks ${tag}!`;
    const { text, mentions } = protectMentions(draft);
    expect(text).toBe("Lunch with [[M1]] today, thanks [[M1]]!");
    expect(mentions).toEqual([tag]);
    expect(restoreMentions(text, mentions)).toBe(draft);
  });

  test("a mention the model dropped is appended, invented ones removed", () => {
    expect(restoreMentions("Great lunch today [[M4]]", [tag])).toBe(
      `Great lunch today ${tag}`,
    );
  });

  test("the request never sends raw profile ids", () => {
    const request = buildRewriteRequest({ draft: `Hi ${tag}`, mode: "shorter" });
    expect(request.messages[0].content).not.toContain("64f0c0ffee");
    expect(request.system).toContain("[[M1]]");
    expect(request.system).toMatch(/shorter/i);
  });

  test("unknown modes fall back to improve", () => {
    const request = buildRewriteRequest({ draft: "hello", mode: "nope" });
    expect(request.system).toMatch(/Improve the clarity/);
  });

  test("cleanRewrite strips preambles, fences and wrapping quotes", () => {
    expect(cleanRewrite("Here's the rewritten post: Sunny day!")).toBe("Sunny day!");
    expect(cleanRewrite("```\nSunny day!\n```")).toBe("Sunny day!");
    expect(cleanRewrite('"Sunny day!"')).toBe("Sunny day!");
    expect(cleanRewrite("Post: keep me")).toBe("Post: keep me");
  });

  test("truncateCaption does not leave half a mention", () => {
    const long = `${"a".repeat(POST_CAPTION_MAX - 10)} ${tag}`;
    const cut = truncateCaption(long);
    expect(cut.length).toBeLessThanOrEqual(POST_CAPTION_MAX);
    expect(cut).not.toContain("@[");
  });

  test("rewritePostDraft calls the model and restores tags", async () => {
    const complete = jest.fn(async ({ messages }) => {
      expect(messages[0].content).toContain("[[M1]]");
      return "Here is the post: Had an amazing lunch with [[M1]] 🍜";
    });
    const result = await rewritePostDraft({
      draft: `lunch with ${tag} was good`,
      mode: "emoji",
      complete,
    });
    expect(result).toBe(`Had an amazing lunch with ${tag} 🍜`);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  test("rewritePostDraft refuses an empty draft and empty replies", async () => {
    const complete = jest.fn(async () => "   ");
    await expect(rewritePostDraft({ draft: "  ", complete })).rejects.toThrow(
      /few words/,
    );
    expect(complete).not.toHaveBeenCalled();
    await expect(rewritePostDraft({ draft: "hi", complete })).rejects.toThrow(
      /empty/,
    );
  });
});
