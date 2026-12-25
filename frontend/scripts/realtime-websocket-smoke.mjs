import { createClient } from "@supabase/supabase-js";

const required = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "REALTIME_TEAM_ID",
  "REALTIME_OTHER_TEAM_ID",
  "REALTIME_OWNER_EMAIL",
  "REALTIME_OTHER_OWNER_EMAIL",
  "REALTIME_OUTSIDER_EMAIL",
  "REALTIME_TEST_PASSWORD",
];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Missing required environment variable: ${name}`);
}

const {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  REALTIME_TEAM_ID,
  REALTIME_OTHER_TEAM_ID,
  REALTIME_OWNER_EMAIL,
  REALTIME_OTHER_OWNER_EMAIL,
  REALTIME_OUTSIDER_EMAIL,
  REALTIME_TEST_PASSWORD,
} = process.env;

const clients = [];
const timeoutMs = 12_000;

async function createAuthenticatedClient(email) {
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
    realtime: { params: { eventsPerSecond: 10 } },
  });
  clients.push(client);

  const { data, error } = await client.auth.signInWithPassword({
    email,
    password: REALTIME_TEST_PASSWORD,
  });
  if (error || !data.session?.access_token) {
    throw new Error(`Local Auth sign-in failed for a Realtime fixture: ${error?.message ?? "missing session"}`);
  }
  await client.realtime.setAuth(data.session.access_token);
  return client;
}

async function subscribeStatus(client, topic) {
  const channel = client.channel(topic, {
    config: {
      private: true,
      broadcast: { ack: true, self: false },
    },
  });
  const status = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve("TIMED_OUT"), timeoutMs);
    channel.subscribe((nextStatus) => {
      if (["SUBSCRIBED", "CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(nextStatus)) {
        clearTimeout(timer);
        resolve(nextStatus);
      }
    });
  });
  return { channel, status };
}

async function expectAllowed(client, topic, label, send = false) {
  const { channel, status } = await subscribeStatus(client, topic);
  try {
    if (status !== "SUBSCRIBED") {
      throw new Error(`${label}: expected SUBSCRIBED, received ${status}`);
    }
    if (send) {
      const result = await channel.send({
        type: "broadcast",
        event: "phase3_realtime_probe",
        payload: { check: "authorized-member" },
      });
      if (result !== "ok") {
        throw new Error(`${label}: authorized Broadcast send returned ${result}`);
      }
    }
    console.log(`PASS ${label}`);
  } finally {
    await channel.unsubscribe();
  }
}

async function expectDenied(client, topic, label) {
  const { channel, status } = await subscribeStatus(client, topic);
  try {
    if (status !== "CHANNEL_ERROR") {
      throw new Error(`${label}: expected authorization CHANNEL_ERROR, received ${status}`);
    }
    console.log(`PASS ${label}`);
  } finally {
    await channel.unsubscribe();
  }
}

try {
  const owner = await createAuthenticatedClient(REALTIME_OWNER_EMAIL);
  const otherOwner = await createAuthenticatedClient(REALTIME_OTHER_OWNER_EMAIL);
  const outsider = await createAuthenticatedClient(REALTIME_OUTSIDER_EMAIL);
  const anonymous = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  clients.push(anonymous);

  await expectAllowed(
    owner,
    `team-chat-${REALTIME_TEAM_ID}`,
    "workspace owner joins own private Team Chat and can broadcast",
    true,
  );
  await expectAllowed(
    owner,
    `incident-chat-${REALTIME_TEAM_ID}-phase3`,
    "workspace owner joins own private Incident Chat",
  );
  await expectAllowed(
    owner,
    `team-mission-${REALTIME_TEAM_ID}`,
    "workspace owner joins own private Team Mission channel",
  );
  await expectDenied(
    owner,
    `team-chat-${REALTIME_OTHER_TEAM_ID}`,
    "workspace owner cannot join another workspace Team Chat",
  );
  await expectAllowed(
    otherOwner,
    `team-chat-${REALTIME_OTHER_TEAM_ID}`,
    "second workspace owner joins only their own Team Chat",
  );
  await expectDenied(
    otherOwner,
    `incident-chat-${REALTIME_TEAM_ID}-phase3`,
    "second workspace owner cannot join another workspace Incident Chat",
  );
  await expectDenied(
    outsider,
    `team-chat-${REALTIME_TEAM_ID}`,
    "authenticated non-member cannot join a workspace channel",
  );
  await expectDenied(
    anonymous,
    `team-chat-${REALTIME_TEAM_ID}`,
    "anonymous client cannot join a private workspace channel",
  );

  console.log("Realtime WebSocket authorization and Broadcast integration passed.");
} finally {
  await Promise.all(clients.map((client) => client.removeAllChannels().catch(() => undefined)));
  await Promise.all(clients.map((client) => client.auth.signOut().catch(() => undefined)));
}
