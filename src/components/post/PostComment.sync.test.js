import React, { useEffect, useState } from "react";
import { act, render, screen } from "@testing-library/react";
import PostComment from "./PostComment";

jest.mock("../../api/api", () => ({ __esModule: true, default: { post: jest.fn(), get: jest.fn() } }));
jest.mock("../../services/geminiService", () => ({ generateSmartReplies: jest.fn(async () => []) }));
jest.mock("../UserPP", () => () => null);
jest.mock("./MentionInput", () => () => null);
jest.mock("./SingleComment", () => ({ comment }) => <p>{comment.body}</p>);
jest.mock("react-router-dom", () => ({ useLocation: () => ({ pathname: "/" }) }), { virtual: true });

const list = (...bodies) => bodies.map((body) => ({ _id: body, body }));

// Same wiring as Post.js: the post keeps its own copy of the comment list and
// follows the incoming data. `queue` holds refreshes that land back to back,
// as the cached and the fresh feed do.
let setPost;
let parentRenders = 0;
function Parent({ first, queue }) {
  const [post, set] = useState({ _id: "p1", comments: first });
  const [allComments, setAllComments] = useState(first);
  setPost = set;
  useEffect(() => {
    setAllComments(post.comments);
    if (post.comments !== first && queue.length) set({ _id: "p1", comments: queue.shift() });
  }, [first, post.comments, queue]);
  parentRenders += 1;
  if (parentRenders > 50) throw new Error("the post and its comment box keep updating each other");
  return <PostComment post={post} allComments={allComments} setAllComments={setAllComments} />;
}

test("two refreshes in a row settle instead of swapping copies forever", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  render(<Parent first={list("one")} queue={[list("one", "two")]} />);
  act(() => {
    setPost({ _id: "p1", comments: list("one", "old") });
  });
  const settled = parentRenders;
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  expect(parentRenders).toBe(settled);
  expect(parentRenders).toBeLessThan(15);
  expect(screen.getByText("two")).toBeInTheDocument();
  console.error.mockRestore();
});

test("a list from the parent is never sent back to it", async () => {
  const setAllComments = jest.fn();
  const first = list("one");
  const second = list("one", "two");
  const view = render(
    <PostComment post={{ _id: "p1", comments: first }} allComments={first} setAllComments={setAllComments} />,
  );
  await act(async () => {
    view.rerender(
      <PostComment post={{ _id: "p1", comments: second }} allComments={second} setAllComments={setAllComments} />,
    );
  });

  expect(screen.getByText("two")).toBeInTheDocument();
  expect(setAllComments).not.toHaveBeenCalled();
});
