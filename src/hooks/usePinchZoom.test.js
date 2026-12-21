import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import usePinchZoom from "./usePinchZoom";

const Photo = ({ src }) => {
  const { stageRef, zoomed, style, touch } = usePinchZoom(src);
  return (
    <div ref={stageRef} data-testid="stage" {...touch}>
      <img src={src} alt="photo" style={style} />
      <p>{zoomed ? "zoomed" : "whole"}</p>
    </div>
  );
};

const at = (x, y) => ({ clientX: x, clientY: y });
const size = { left: 0, top: 0, width: 400, height: 400 };
let clock;

beforeEach(() => {
  clock = 1000;
  jest.spyOn(Date, "now").mockImplementation(() => clock);
  jest.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(size);
  for (const [name, value] of [["clientWidth", 400], ["clientHeight", 400], ["offsetWidth", 400], ["offsetHeight", 400]]) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value });
  }
});
afterEach(() => jest.restoreAllMocks());

const tap = (x, y) => {
  const photo = screen.getByAltText("photo");
  fireEvent.touchStart(photo, { touches: [at(x, y)] });
  clock += 60;
  fireEvent.touchEnd(photo, { touches: [], changedTouches: [at(x, y)] });
};

test("a double tap zooms in on that spot, another one zooms back out", () => {
  render(<Photo src="a.png" />);
  tap(300, 200);
  clock += 250;
  tap(300, 200);
  // 100 px right of the middle stays under the finger: 100 - 100 * 2.5
  expect(screen.getByAltText("photo").style.transform).toBe("translate(-150px, 0px) scale(2.5)");
  clock += 1000;
  tap(200, 200);
  clock += 100;
  tap(200, 200);
  expect(screen.getByText("whole")).toBeInTheDocument();
});

test("two slow taps do nothing", () => {
  render(<Photo src="a.png" />);
  tap(200, 200);
  clock += 400;
  tap(200, 200);
  expect(screen.getByText("whole")).toBeInTheDocument();
});

test("a pinch zooms, dragging stops at the photo's edge, and the next photo starts whole", () => {
  const { rerender } = render(<Photo src="a.png" />);
  const photo = screen.getByAltText("photo");
  fireEvent.touchStart(photo, { touches: [at(150, 200), at(250, 200)] });
  fireEvent.touchMove(photo, { touches: [at(100, 200), at(300, 200)] });
  expect(photo.style.transform).toBe("translate(0px, 0px) scale(2)");
  fireEvent.touchMove(photo, { touches: [at(-900, 200), at(900, 200)] });
  expect(photo.style.transform).toContain("scale(4)");
  fireEvent.touchMove(photo, { touches: [at(100, 200), at(300, 200)] });
  fireEvent.touchEnd(photo, { touches: [at(100, 200)] });
  fireEvent.touchMove(photo, { touches: [at(1100, 200)] });
  expect(photo.style.transform).toBe("translate(200px, 0px) scale(2)");
  act(() => rerender(<Photo src="b.png" />));
  expect(screen.getByText("whole")).toBeInTheDocument();
});
