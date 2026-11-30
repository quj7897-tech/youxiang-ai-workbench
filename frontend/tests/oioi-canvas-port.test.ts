import { describe, expect, it, vi } from "vitest";
import { canvasPort } from "../app/oioi/canvasPort";

describe("canvas workspace selection", () => {
  it("opens an A+ project in the workspace where it was created", async () => {
    const fetchProjects = vi.fn(async () => new Response(JSON.stringify({
      items: [{id: "aplus-project"}],
    }))) as unknown as typeof fetch;
    expect(await canvasPort("3003", "aplus-project", fetchProjects)).toBe("8013");
  });

  it("keeps old projects and the default canvas in the original workspace", async () => {
    const fetchProjects = vi.fn(async () => new Response(JSON.stringify({
      items: [{id: "aplus-project"}],
    }))) as unknown as typeof fetch;
    expect(await canvasPort("3003", "existing-project", fetchProjects)).toBe("8011");
    expect(await canvasPort("3003", null, fetchProjects)).toBe("8011");
    expect(await canvasPort("3002", "aplus-project", fetchProjects)).toBe("8011");
  });

  it("preserves the original workspace when the project list is unavailable", async () => {
    const fetchProjects = vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await canvasPort("3003", "existing-project", fetchProjects)).toBe("8011");
  });
});
