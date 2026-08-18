import { describe, expect, it } from "vitest";
import {
  commitControlSession,
  destroyControlSession,
  readControlSession,
} from "../../app/control/auth.server";

describe("impersonation session", () => {
  it("can start and restore the original staff session", async () => {
    const login = new Request("http://localhost/control/login", {
      headers: { cookie: "" },
    });
    const started = await commitControlSession(login, {
      staffId: "staff-1",
      impersonatingShop: "a.myshopify.com",
    });
    const impersonating = new Request("http://localhost/control", {
      headers: { cookie: started.split(";")[0] },
    });
    const during = await readControlSession(impersonating);
    expect(during?.staffId).toBe("staff-1");
    expect(during?.impersonatingShop).toBe("a.myshopify.com");

    const restoredCookie = await commitControlSession(impersonating, {
      staffId: "staff-1",
    });
    const restored = await readControlSession(
      new Request("http://localhost/control", {
        headers: { cookie: restoredCookie.split(";")[0] },
      }),
    );
    expect(restored?.staffId).toBe("staff-1");
    expect(restored?.impersonatingShop).toBeUndefined();

    const destroyed = await destroyControlSession(impersonating);
    const afterLogout = await readControlSession(
      new Request("http://localhost/control", {
        headers: { cookie: destroyed.split(";")[0] },
      }),
    );
    expect(afterLogout).toBeNull();
  });
});
