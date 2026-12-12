import { TabClaim } from "../../../ts/sync/TabClaim";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.each([
  ["with Web Locks", navigator.locks],
  ["by messages only", null],
])("TabClaim %s", (_, locks) => {
  const claims: TabClaim[] = [];
  const tab = (username = "alice") => {
    const claim = new TabClaim(username, locks);
    claims.push(claim);
    return claim;
  };

  afterEach(async () => {
    claims.splice(0).forEach((claim) => claim.close());
    await pause(20);
  });

  test("a newer tab takes them over once the older one has stopped", async () => {
    const events: string[] = [];
    await tab().claim(async () => {
      events.push("first stopping");
      await pause(100);
      events.push("first stopped");
    });

    const start = Date.now();
    expect(await tab().claim(async () => undefined)).toBe(true);
    events.push("second active");

    expect(events).toEqual(["first stopping", "first stopped", "second active"]);
    expect(Date.now() - start).toBeLessThan(TabClaim.RELEASE_TIMEOUT);
  });

  test("of two tabs claiming at once, exactly one keeps them", async () => {
    let lost = 0;
    const first = tab();
    const second = tab();
    const won = await Promise.all([first.claim(async () => void lost++), second.claim(async () => void lost++)]);
    await pause(50);

    expect(won.filter((w) => w).length - lost).toBe(1);
  });

  test("another user's tabs are left alone", async () => {
    const lost: string[] = [];
    await tab().claim(async () => void lost.push("alice"));
    await tab("bob").claim(async () => undefined);

    expect(lost).toEqual([]);
  });
});

describe("TabClaim with Web Locks", () => {
  const claims: TabClaim[] = [];
  const tab = () => {
    const claim = new TabClaim("carol", navigator.locks);
    claims.push(claim);
    return claim;
  };

  afterEach(async () => {
    claims.splice(0).forEach((claim) => claim.close());
    await pause(20);
  });

  test("the first tab gets the notes at once", async () => {
    const start = Date.now();
    expect(await tab().claim(async () => undefined)).toBe(true);
    expect(Date.now() - start).toBeLessThan(100);
  });

  test("a closed tab's notes are taken at once", async () => {
    const first = tab();
    await first.claim(async () => undefined);
    first.close();
    await pause(20);

    const start = Date.now();
    expect(await tab().claim(async () => undefined)).toBe(true);
    expect(Date.now() - start).toBeLessThan(100);
  });

  test("claiming them again in the same tab keeps them", async () => {
    const lost: string[] = [];
    const claim = tab();
    await claim.claim(async () => void lost.push("lost"));

    const start = Date.now();
    expect(await claim.claim(async () => void lost.push("lost"))).toBe(true);
    expect(Date.now() - start).toBeLessThan(100);
    expect(lost).toEqual([]);
  });

  test("a tab that doesn't answer has them taken after the timeout", async () => {
    let release!: () => void;
    let stolen = false;
    // A frozen tab: holds the lock, answers no claim.
    navigator.locks.request("notes-carol", () => new Promise<void>((resolve) => (release = resolve))).catch(() => (stolen = true));
    await pause(20);

    const start = Date.now();
    expect(await tab().claim(async () => undefined)).toBe(true);
    expect(Date.now() - start).toBeGreaterThanOrEqual(TabClaim.RELEASE_TIMEOUT - 50);
    await pause(20);
    expect(stolen).toBe(true);
    release();
  });

  test("a tab whose lock was taken is told it lost them", async () => {
    const lost: string[] = [];
    await tab().claim(async () => void lost.push("first"));

    await navigator.locks.request("notes-carol", { steal: true }, async () => undefined);
    await pause(20);

    expect(lost).toEqual(["first"]);
  });
});

describe("TabClaim by messages only", () => {
  test("the first tab gets the notes after waiting for an answer", async () => {
    const claim = new TabClaim("dave", null);
    const start = Date.now();
    await claim.claim(async () => undefined);
    expect(Date.now() - start).toBeGreaterThanOrEqual(TabClaim.RELEASE_TIMEOUT - 50);
    claim.close();
  });
});
