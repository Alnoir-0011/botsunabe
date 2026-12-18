import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  landingRotation,
  rouletteDurationMs,
  SeasoningRoulette,
} from "@/client/components/SeasoningRoulette.tsx";

afterEach(() => {
  vi.useRealTimers();
});

describe("landingRotation", () => {
  it.each([
    [0, 2],
    [1, 2],
    [0, 3],
    [2, 3],
    [3, 4],
  ])("%s 番目の区画（全 %s 区画）は、回したあと、区画の真ん中が針の真下に来る", (index, count) => {
    const angle = landingRotation(index, count);

    const middle = (index + 0.5) * (360 / count);
    expect((((middle + angle) % 360) + 360) % 360).toBeCloseTo(0);
  });

  it("何周か回してから止まる", () => {
    expect(landingRotation(0, 4)).toBeGreaterThanOrEqual(360 * 3);
  });
});

describe("SeasoningRoulette", () => {
  it("同票の味付けだけを盤に載せる（読み上げには出さず、画面にだけ出す）", () => {
    const { container } = render(
      <SeasoningRoulette candidates={["junkApp", "tool"]} result="tool" onDone={() => {}} />,
    );

    expect(container.querySelectorAll("path[d^='M150 150']")).toHaveLength(2);
    expect(container).toHaveTextContent("クソアプリ");
    expect(container).toHaveTextContent("ツール");
    expect(container).not.toHaveTextContent("子ども向け");
    expect(screen.getByTestId("roulette-wheel")).toHaveAttribute("aria-hidden", "true");
  });

  it("回し始めると、決まった味付けの位置に止まる角度まで回す", () => {
    vi.useFakeTimers();
    render(<SeasoningRoulette candidates={["junkApp", "tool"]} result="tool" onDone={() => {}} />);
    const wheel = screen.getByTestId("roulette-wheel");
    expect(wheel.style.transform).toBe("rotate(0deg)");

    act(() => vi.advanceTimersByTime(100));

    expect(wheel.style.transform).toBe(`rotate(${landingRotation(1, 2)}deg)`);
    expect(wheel.style.transition).toContain(`${rouletteDurationMs}ms`);
  });

  it("止まったあとに、終わりを知らせる。それまでは知らせない", () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<SeasoningRoulette candidates={["junkApp", "tool"]} result="junkApp" onDone={onDone} />);

    act(() => vi.advanceTimersByTime(rouletteDurationMs));
    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));

    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
