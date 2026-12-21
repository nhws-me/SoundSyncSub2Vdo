import { describe, expect, it } from "vitest";
import { clampNotificationCount, resolveNotificationUrl } from "./notify";

describe("notification sound helpers", () => {
  it("clamps notification repeat counts to 1..3", () => {
    expect(clampNotificationCount(0)).toBe(1);
    expect(clampNotificationCount(-5)).toBe(1);
    expect(clampNotificationCount(1)).toBe(1);
    expect(clampNotificationCount(2)).toBe(2);
    expect(clampNotificationCount(3)).toBe(3);
    expect(clampNotificationCount(10)).toBe(3);
    expect(clampNotificationCount(Number.NaN)).toBe(1);
    expect(clampNotificationCount(2.9)).toBe(2);
  });

  it("resolves notification.mp3 relative to BASE_URL", () => {
    expect(resolveNotificationUrl("/")).toBe("/notification.mp3");
    expect(resolveNotificationUrl("/app")).toBe("/app/notification.mp3");
    expect(resolveNotificationUrl("/app/")).toBe("/app/notification.mp3");
  });
});
