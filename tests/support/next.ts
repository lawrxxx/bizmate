import { vi } from "vitest";
import * as support from "./browser";

vi.mock("next/headers", () => support.nextHeaders);
vi.mock("next/navigation", () => support.nextNavigation);
vi.mock("next/server", () => support.nextServer);
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// Outside a page render, React's per-request cache would never empty.
vi.mock("react", async (real) => ({ ...(await real<object>()), cache: (f: unknown) => f }));
