import { assertEquals } from "@std/assert";
import {
  getDeliveredFailureChannelIds,
  getRecoveryFailureRunIds,
  hasDeliveredFailureToChannel,
  isSupersededByLaterSuccess,
} from "../_shared/alert-recovery.ts";

Deno.test("recovery references a prior failed workflow run", () => {
  assertEquals(
    getRecoveryFailureRunIds(
      300,
      { github_run_id: 200, conclusion: "failure" },
      [],
    ),
    [200],
  );
});

Deno.test("recovery references a failed earlier attempt of the same run", () => {
  assertEquals(
    getRecoveryFailureRunIds(
      300,
      { github_run_id: 200, conclusion: "success" },
      [
        { run_attempt: 1, conclusion: "failure" },
        { run_attempt: 2, conclusion: "success" },
      ],
    ),
    [300],
  );
});

Deno.test("successful workflows without a prior failure are not recoveries", () => {
  assertEquals(
    getRecoveryFailureRunIds(
      300,
      { github_run_id: 200, conclusion: "success" },
      [{ run_attempt: 1, conclusion: "success" }],
    ),
    [],
  );
  assertEquals(getRecoveryFailureRunIds(300, null, []), []);
});

Deno.test("recovery is sent only to channels that received the failure", () => {
  assertEquals(
    getDeliveredFailureChannelIds([
      { channel_id: "email-a", status: "sent" },
      { channel_id: "email-a", status: "sent" },
      { channel_id: "email-b", status: "pending" },
      { channel_id: "email-c", status: "failed" },
      { channel_id: "email-d", status: "delivery_unknown" },
    ]),
    ["email-a"],
  );
});

Deno.test("recovery has no eligible destination when no failure was delivered", () => {
  assertEquals(
    getDeliveredFailureChannelIds([
      { channel_id: "email-a", status: "pending" },
      { channel_id: "email-b", status: "delivery_unknown" },
    ]),
    [],
  );
});

Deno.test("a later successful workflow supersedes an unsent earlier failure", () => {
  assertEquals(
    isSupersededByLaterSuccess(100, {
      github_run_id: 101,
      conclusion: "success",
    }),
    true,
  );
  assertEquals(
    isSupersededByLaterSuccess(100, {
      github_run_id: 101,
      conclusion: "failure",
    }),
    false,
  );
  assertEquals(isSupersededByLaterSuccess(100, null), false);
});

Deno.test("a recovery is restricted to the channel that received the failure", () => {
  const deliveries = [
    { channel_id: "email-a", status: "sent" },
    { channel_id: "email-b", status: "pending" },
  ];
  assertEquals(hasDeliveredFailureToChannel(deliveries, "email-a"), true);
  assertEquals(hasDeliveredFailureToChannel(deliveries, "email-b"), false);
});
