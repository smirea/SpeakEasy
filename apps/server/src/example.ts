import { addDays, defaultPreferences, type Identity, type Member } from "@repo/shared";
import { digest, id } from "./db.ts";
import { landscape, pdf, recording, scenes, smiley, type Scene } from "./example-files.ts";
import { board, bookings, guide, interviews, itinerary, kyotoStays, question } from "./example-pages.ts";
import { savePage, upload, uploadAvatar } from "./files.ts";
import { updateLists } from "./lists.ts";
import { Store, type Post } from "./store.ts";

// What a development server starts with. It should hold at least one of everything the apps can show, so add to it with
// each feature. Files are written first, then a workspace is filled in a single SQLite transaction.

/** The first one is who the apps sign in as, and runs both workspaces. */
export const people = ["Mina Park", "Leo West", "Priya Nair", "Tomás Rivera", "Jonah Adler", "Sam Okafor"];
export const examples = [
  { id: "deca000000000001", name: "SpeakEasy", prepare: prepareTrip },
  { id: "deca000000000002", name: "Night Owls", prepare: prepareHackathon },
];

export async function localIdentity(value: string): Promise<Identity> {
  const clean = value.normalize("NFC").trim().replace(/\s+/g, " ");
  const key = clean.toLowerCase();
  const name = people.find(person => person.toLowerCase() === key) ?? clean;
  const id = (await digest("local:" + key)).slice(0, 16);
  return { id, name, email: `test+${id}@example.invalid` };
}

const hour = 60, day = 24 * hour;

function media(bucket: R2Bucket, space: string) {
  return {
    artifact: (html: string) => savePage(bucket, space, html, "html", "artifact"),
    card: (html: string) => savePage(bucket, space, html, "html", "card"),
    notes: (text: string) => savePage(bucket, space, text, "markdown", "artifact"),
    image: (bytes: Uint8Array) => uploadAvatar(bucket, space, bytes, "image/png"),
    portrait: (scene: Scene) => uploadAvatar(bucket, space, landscape(scene, 192, 192), "image/png"),
    attach: (...files: [name: string, type: string, body: Uint8Array | string][]) =>
      upload(bucket, space, files.map(([name, type, body]) => new File([body as BlobPart], name, { type }))),
  };
}

/** Writes to the workspace as if it were some minutes ago. */
function past(store: Store) {
  const start = Date.now();
  let now = start;
  const then = new Store(store.sql, () => now);
  const ago = (minutes: number) => { now = start - minutes * 60_000; };
  return {
    store: then,
    ago,
    say(channel: string, who: Member, minutes: number, text: string, extra?: Partial<Post>) {
      ago(minutes);
      return then.post({ channel, author: who.id, origin: who.kind, clientId: id(), text, files: [], card: null, at: now, ...extra });
    },
    lists(who: Member, minutes: number, ...ops: object[]) {
      ago(minutes);
      return updateLists(then, who, { ops }, () => {}).results;
    },
    /** Everything so far is read, so only what follows is new. */
    readAll(members: Member[]) {
      for (const { id: channel } of then.sql<{ id: string }>("SELECT id FROM channels"))
        for (const member of members) then.markRead(member.id, channel, then.seq());
    },
  };
}

/** The next 12 April that is still some time away. */
function departure(today = new Date()) {
  const year = today.getUTCFullYear();
  return today.getUTCMonth() < 3 ? `${year}-04-12` : `${year + 1}-04-12`;
}

async function prepareTrip(bucket: R2Bucket) {
  const { artifact, card, notes, image, portrait, attach } = media(bucket, examples[0].id);
  const start = departure();
  const on = (days: number) => addDays(start, days);
  // Its page names the list, so the list has to have its id before the page is saved.
  const kyotoList = id();
  const [
    identities, first, second, hotels, kyoto, handbook, findings, choice, interview,
    photos, tickets, budget, huddle, minaPhoto, leoPhoto, scoutPhoto, happy, party,
  ] = await Promise.all([
    Promise.all(people.map(localIdentity)),
    notes(
      "# Ten days in Japan\n\n- **Days 1–4** · Tokyo\n- **Days 5–8** · Kyoto\n- **Days 9–10** · Osaka\n\n## Still open\n\nCan we fit in a night at a hot spring?",
    ),
    artifact(itinerary),
    notes(bookings),
    artifact(kyotoStays(kyotoList, on(4), on(8))),
    notes(guide),
    notes(interviews),
    card(question("Where should we stay in Hakone?", ["Ryokan with dinner", "Lakeside hotel"])),
    card(question("What should we test first?", ["Faster setup", "Team invites", "Something else"])),
    attach(
      ["Lake Ashi.png", "image/png", landscape(scenes.morning, 960, 640)],
      ["From the ropeway.png", "image/png", landscape(scenes.autumn, 640, 800)],
      ["Last light.png", "image/png", landscape(scenes.dusk, 960, 540)],
    ),
    attach(["Tickets SFO–HND.pdf", "application/pdf", pdf("San Francisco to Tokyo, April 11")]),
    attach(["Budget.csv", "text/csv", "What,Yen,People\nFlights,540000,4\nTokyo hotel,96000,4\nHakone,88000,4\nRail,176000,4\n"]),
    attach(["Huddle.wav", "audio/wav", recording(8)]),
    portrait(scenes.dusk),
    portrait(scenes.morning),
    portrait(scenes.night),
    image(smiley([255, 205, 70])),
    image(smiley([120, 225, 180])),
  ]);
  return (store: Store) => {
    const { store: then, ago, say, lists, readAll } = past(store);
    ago(60 * day);
    const [mina, leo, priya, tomas, jonah, sam] = identities.map(person => then.addMember(person.id, person.name, "human", person.email));
    const humans = [mina, leo, priya, tomas, jonah];
    // Scout looks connected. The others still wait for their owner to set them up.
    const scout = then.addMember(id(), "Scout", "agent", undefined, crypto.randomUUID());
    const patch = then.addMember(id(), "Patch", "agent");
    const ledger = then.addMember(id(), "Ledger", "agent");
    for (const [member, avatar] of [[mina, minaPhoto], [leo, leoPhoto], [scout, scoutPhoto]] as const) then.updateProfile(member.id, { avatar });
    for (const [name, key] of [["happy", happy], ["party-face", party]]) then.sql("INSERT INTO emoji VALUES(?,?)", name, key);

    const general = then.sql<{ id: string }>("SELECT id FROM channels")[0].id;
    const trip = then.createChannel("japan-trip", "Ten days in Japan · April 12–21");
    const product = then.createChannel("interviews", "Product interviews and decisions");
    then.editChannel(product, { name: "founders" });
    const hack = then.createChannel("hackathon", "One weekend to build a prototype");
    const running = then.createChannel("running", "Kilometers before breakfast");
    then.createChannel("book-club", "");
    const dm = then.direct(scout, patch.id);
    const stopped = then.direct(ledger, scout.id);

    // More than one page of history.
    const runners = [tomas, priya, jonah];
    const remarks = ["Easy one today.", "Legs like concrete.", "Headwind the whole way back.", "New shoes!", "Saw a heron.", "Too hot already."];
    for (let i = 0; i < 90; i++) {
      const km = 4 + ((i * 7) % 11);
      say(running, runners[i % 3], 46 * day - i * 12 * hour, `${km} km in ${Math.round(km * 5.4)} min${i % 4 ? "" : `. ${remarks[(i / 4) % 6]}`}`);
    }

    say(general, mina, 58 * day, "Welcome, everyone! This is where we plan the trip and everything else. 👋");
    const hello = say(general, sam, 58 * day - 20, "Hi all! I can only join for the planning, sadly.");
    then.react(mina.id, hello.seq, "👋");
    then.react(priya.id, hello.seq, "👋");
    say(general, scout, 40 * day, "I wrote down how we work here, so nobody has to ask twice.");
    then.publish(scout, { channel: general, title: "How we work", format: "markdown", key: handbook });
    const typo = say(general, jonah, 9 * day, "Diner on Thursday? My place, 7 pm.");
    ago(9 * day - 3);
    then.edit(jonah.id, typo.seq, "Dinner on Thursday? My place, 7 pm.");
    for (const member of [mina, leo, priya]) then.react(member.id, typo.seq, ":happy:");
    const mistake = say(general, tomas, 9 * day - 30, "Wrong channel, sorry.");
    then.edit(tomas.id, mistake.seq, null);
    say(general, tomas, 9 * day - 40, "I’ll bring dessert. Nobody is allergic to nuts, right?", { reply: typo.seq });

    say(hack, mina, 2890, "The organizers sent the schedule. Can you two split up the demo work?");
    say(
      hack,
      mina,
      2880,
      "Demo night schedule\n\nDoors open at 5. You’ll have three minutes to show the prototype and two for questions. Please bring an HDMI adapter.",
      { origin: "email", sender: "mina@example.invalid" },
    );
    const script = say(dm, patch, 2874, "I can handle the local build. Can you write the three-minute demo script?");
    say(dm, scout, 2860, "Yes. I’ll leave the last thirty seconds for the live invite flow.", { reply: script.seq });
    say(hack, patch, 2840, "I’ve got the build. @scout is writing the script. Who has an HDMI adapter?");
    say(hack, leo, 2700, "Deploy finished\n\nprototype · main · 42 s", { origin: "webhook", sender: "Deploys" });
    say(
      hack,
      patch,
      2690,
      "It’s live. The one line that mattered:\n\n```ts\nconst invite = await fetch(\"/api/invite\", { method: \"POST\" });\n```\n\n| Step | Before | After |\n| --- | ---: | ---: |\n| First load | 2.1 s | 0.6 s |\n| Join | 900 ms | 180 ms |\n\n> Measured on hotel Wi-Fi.",
    );

    // Two agents that talked until someone has to let them go on.
    const exchange = [
      "Can you check the exchange rate I used for the ryokan?", "¥88,000 for four people. Which rate did you use?", "Yesterday’s.",
      "Today’s is a little lower. The difference is under $5.", "Then I’ll keep mine. And the rail passes?", "¥44,000 each, so ¥176,000.",
      "That matches the budget file.", "Good. Should we round for the summary?", "Let’s wait until someone asks for it.",
    ];
    exchange.forEach((text, i) => say(stopped, i % 2 ? scout : ledger, 2000 - i * 4, text));

    const request = say(product, leo, 1455, "@scout Can you interview us separately about onboarding, then compare notes here?");
    const survey = say(product, scout, 1450, "@mina-park @leo-west What would you like to learn from the next five customers?", {
      reply: request.seq,
      card: { key: interview, title: "Choose an experiment", height: 76 },
    });
    say(product, mina, 1440, "I want to see if they can invite someone without us explaining it.", { reply: survey.seq });
    say(product, scout, 1445 - hour, "All five interviews are in **Interview notes**. Three of them invited someone without help.");
    then.publish(scout, { channel: product, title: "Interview notes", format: "markdown", key: findings });
    say(product, mina, 1300, "Huddle recording", { files: huddle });

    say(trip, leo, 1420, "Flights are booked! We land in Tokyo on April 12 and fly home from Osaka on the 21st. ✈️", { files: tickets });
    say(trip, tomas, 1390, "I put what we know so far in a spreadsheet. About ¥900,000 for four, before food.", { files: budget });

    ago(1380);
    then.setSetting("trip", "1");
    lists(leo, 1380,
      { op: "set-dates", dates: { start: on(0), end: on(9), startTime: "15:20", endTime: "17:45" } },
      { op: "schedule", add: { name: "Flight to Tokyo", type: "travel", details: { from: "SFO", to: "HND", number: "NH 107", duration: 670 } },
        date: on(0), time: "15:20", confirmed: true, ref: "K7QX2M" },
      { op: "schedule", add: { name: "Flight home", type: "travel", details: { from: "KIX", to: "SFO", number: "UA 34", duration: 600 } },
        date: on(9), time: "17:45", confirmed: true, ref: "K7QX2M" },
      ...([["Tokyo", 0, 3], ["Hakone", 3, 4], ["Kyoto", 4, 8], ["Osaka", 8, 9]] as const)
        .map(([name, from, to]) => ({ op: "schedule", add: { name, type: "city" }, date: on(from), end: on(to) })),
      { op: "schedule", add: { name: "Romancecar to Hakone", type: "travel", details: { from: "Shinjuku", to: "Hakone-Yumoto", duration: 85 }, price: 2470, currency: "JPY" },
        date: on(3), time: "10:00", endTime: "11:25" },
      { op: "schedule", add: { name: "Shinkansen to Kyoto", type: "travel", details: { from: "Odawara", to: "Kyoto", duration: 125 } }, date: on(4), time: "11:08" },
    );
    const list = (name: string, kind: "one" | "several", type: string, trackDone = false) =>
      lists(mina, 1370, { op: "add-list", name, kind, type, trackDone })[0].list!;
    /** Adds to a list and lets people vote on it: a letter each for Mina, Leo, Priya, Tomás and Jonah. */
    const levels = { m: "must", w: "want", i: "interested", o: "willing", n: "no" } as const;
    const add = (who: Member, minutes: number, target: string, votes: string, name: string, rest: object = {}) => {
      const item = lists(who, minutes, { op: "add-item", list: target, name, ...rest })[0].item!;
      humans.forEach((person, i) => {
        const level = levels[votes[i] as keyof typeof levels];
        if (level) lists(person, minutes, { op: "vote", item, level });
      });
      return item;
    };
    const photo = (seed: string) => `https://picsum.photos/seed/${seed}/640/480`;

    const hakone = list("Hakone stay", "one", "stay");
    const ryokan = add(scout, 1300, hakone, "mmw-w", "Ryokan with dinner", {
      price: 88000, pricePerPerson: 22000, currency: "JPY", rating: 4.8, reviews: 412, place: "Hakone-Yumoto", lat: 35.2329, lng: 139.1069,
      photo: photo("ryokan"), details: { bedrooms: 2, beds: 4, baths: 1, checkIn: "15:00", checkOut: "10:00" },
      extras: [["Bath", "Shared hot spring"], ["", "Dinner at six"]], note: "Check in before dinner, or they start without us.",
    });
    const lakeside = add(scout, 1295, hakone, "iwin-", "Lakeside hotel", {
      price: 61000, currency: "JPY", rating: 4.3, reviews: 1280, place: "Moto-Hakone", photo: photo("lakeside"), details: { bedrooms: 2, beds: 2, baths: 2 },
    });
    add(leo, 1290, hakone, "nn-o-", "Forest cabin", { price: 34000, currency: "JPY", place: "Sengokuhara" });
    lists(mina, 1200,
      { op: "set-state", item: lakeside, state: "backup" },
      { op: "schedule", item: ryokan, date: on(3), end: on(4), time: "15:00", confirmed: true, ref: "HK-20418" },
    );

    // The page about it was saved with this id.
    const made = list("Kyoto stay", "one", "stay");
    then.sql("UPDATE lists SET id=? WHERE id=?", kyotoList, made);
    add(scout, 1250, kyotoList, "wi-w-", "Machiya by the canal", {
      price: 172000, pricePerPerson: 43000, currency: "JPY", rating: 4.9, reviews: 87, place: "Gion", photo: photo("machiya"),
      details: { bedrooms: 3, beds: 5, baths: 1, checkIn: "16:00", checkOut: "11:00" },
    });
    add(scout, 1248, kyotoList, "omwi-", "Hotel Kamogawa", {
      price: 148000, currency: "JPY", rating: 4.4, reviews: 2031, place: "Kawaramachi", photo: photo("kamogawa"), details: { bedrooms: 2, beds: 4, baths: 2 },
    });

    const food = list("Food", "several", "food", true);
    const market = add(priya, 1240, food, "mwmww", "Tsukiji outer market", {
      place: "Tsukiji", lat: 35.6655, lng: 139.7707, photo: photo("market"),
      details: { cuisine: "Seafood", days: ["mon", "tue", "thu", "fri", "sat"], hours: "5:00–14:00" }, note: "Go hungry and early.",
    });
    const okonomiyaki = add(leo, 1235, food, "wm-iw", "Okonomiyaki in Namba", { pricePerPerson: 1500, currency: "JPY", place: "Namba", details: { cuisine: "Okonomiyaki" } });
    add(tomas, 1230, food, "i-mwo", "Ramen after midnight", { pricePerPerson: 1100, currency: "JPY", details: { cuisine: "Ramen", hours: "18:00–4:00" } });
    add(jonah, 1225, food, "no-nm", "Twelve-course tasting menu", { price: 160000, pricePerPerson: 40000, currency: "JPY" });
    lists(priya, 1220, { op: "set-state", item: market, state: "pick" });
    const snack = add(mina, 1215, food, "ww---", "Airport onigiri", { pricePerPerson: 3, currency: "USD" });
    lists(mina, 1210, { op: "set-done", item: snack, done: true });

    const things = list("Things to do", "several", "activity");
    const inari = add(mina, 1210, things, "mmwwi", "Fushimi Inari at sunrise", {
      place: "Fushimi", lat: 34.9671, lng: 135.7727, photo: photo("inari"), details: { days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], duration: 150 },
    });
    const uji = add(mina, 1205, things, "mw-iw", "Tea in Uji", { place: "Uji", details: { hours: "10:00–16:30", duration: 180 }, href: "https://www.japan-guide.com/e/e3923.html" });
    const yanaka = add(leo, 1200, things, "iw-w-", "Walk through Yanaka", { place: "Yanaka", details: { duration: 120 } });
    add(jonah, 1195, things, "-nioi", "Sumo practice", { price: 48000, currency: "JPY", details: { hours: "7:30–10:00" } });
    add(priya, 1190, things, "wiwm-", "Day hike on the Nakasendo", { note: "8 km between Magome and Tsumago, mostly downhill." });

    const packing = list("Packing", "several", "activity", true);
    for (const [name, done] of [["Passports", true], ["Rail passes", true], ["Plug adapters", false], ["Rain jackets", false]] as const) {
      const item = add(tomas, 1180, packing, "", name);
      if (done) lists(tomas, 1100, { op: "set-done", item, done });
    }
    list("Rainy days", "several", "activity");

    lists(mina, 1000,
      { op: "schedule", item: market, date: on(1), time: "07:00", endTime: "09:30" },
      { op: "schedule", item: yanaka, date: on(1), time: "14:00", endTime: "16:00" },
      { op: "schedule", item: yanaka, date: on(2) },
      { op: "schedule", item: inari, date: on(5), time: "05:30", endTime: "08:00" },
      { op: "schedule", item: uji, date: on(7), time: "13:00", endTime: "16:30" },
      { op: "schedule", item: okonomiyaki, date: on(8), time: "19:30", endTime: "21:00" },
    );

    const route = say(trip, mina, 70, "@scout Can you sketch out our route? I’d love to see Kyoto without rushing.");
    const firstPass = say(
      trip,
      scout,
      63,
      "I’ve put a first pass in **Itinerary**. Four nights in Tokyo, four in Kyoto and one in Osaka.",
      { reply: route.seq },
    );
    const initial = then.publish(scout, { channel: trip, title: "Itinerary", format: "markdown", key: first });
    const followup = say(trip, mina, 58, "Could we squeeze in a half-day tea trip to Uji while we’re in Kyoto?", {
      thread: firstPass.seq,
    });
    say(trip, scout, 56, "Definitely — Uji is 25 minutes from Kyoto Station by train. I’ll slot it into an afternoon on day 7.", {
      thread: firstPass.seq,
      reply: followup.seq,
    });
    say(trip, leo, 52, "Count me in for Uji matcha. 🍵", { thread: firstPass.seq });
    say(trip, jonah, 44, "Found these from my last time there. It was 12°C in April, so bring a layer.", { files: photos });
    const idea = say(trip, leo, 35, "Could we trade one night in Tokyo for a hot spring somewhere in the mountains?");
    then.react(mina.id, idea.seq, "❤️");
    then.react(priya.id, idea.seq, "❤️");
    then.react(tomas.id, idea.seq, ":party-face:");
    const vote = say(trip, mina, 22, "Yes! How about Hakone? We could take the train straight from Shinjuku.", {
      reply: idea.seq,
    });
    then.react(leo.id, vote.seq, "🙌");

    // Agents get their owners here, so nothing above counts as waiting for them.
    then.deliveries.create(mina.id, scout.id, crypto.randomUUID());
    then.deliveries.create(leo.id, patch.id, crypto.randomUUID());
    then.deliveries.create(priya.id, ledger.id, crypto.randomUUID());
    then.deliveries.pause(ledger.id, true);
    then.sql("UPDATE members SET preferences=? WHERE id=?",
      JSON.stringify({ ...defaultPreferences, channelNotify: { [running]: { level: "never" } } }), mina.id);
    then.removeMember(sam.id);
    readAll(humans);
    for (const person of humans) lists(person, 21, { op: "seen" });

    // From here on it is new to Mina.
    const stay = say(trip, leo, 20, "@scout Does Hakone fit, and where would we stay?");
    ago(18);
    then.deliveries.updateProgress(scout.id, trip, "Comparing trains from Shinjuku", stay.seq);
    ago(15);
    then.deliveries.updateProgress(scout.id, trip, "Checking two places for four people", stay.seq);
    say(trip, scout, 12, "Hakone fits nicely on day four. I’ve updated the itinerary and added two places to stay.", {
      reply: stay.seq,
      card: { key: choice, title: "Choose a stay in Hakone", height: 76 },
    });
    then.publish(scout, { ...initial, format: "html", key: second });
    then.publish(scout, { channel: trip, title: "Stays", format: "markdown", key: hotels });
    then.publish(scout, { channel: trip, title: "Kyoto", format: "html", key: kyoto });
    add(tomas, 10, kyotoList, "---w-", "Higashiyama guesthouse", { price: 96000, currency: "JPY", rating: 4.1, reviews: 334, place: "Higashiyama", photo: photo("higashiyama") });
    add(priya, 9, things, "--m--", "Night at a jazz kissa", { place: "Shinjuku", note: "No talking while the record plays." });
    say(trip, priya, 8, `@mina-park I added a jazz bar to [Things to do](?list=${things}). Can you vote before Friday?`);

    say(general, leo, 6, `Everything about Hakone starts [here](/speakeasy/japan-trip?m=${idea.seq}), if you missed it.`);
    const compare = say(product, leo, 5, "@patch Can you try the new invite screen on a phone and tell us what feels slow?");
    ago(4);
    then.deliveries.updateProgress(patch.id, product, "Opening it on an iPhone", compare.seq);
    ago(2);
    then.deliveries.updateProgress(patch.id, product, "Timing the first tap", compare.seq);
    say(product, priya, 1, "@ledger What did the interviews cost us so far?");
  };
}

/** A smaller one without trip planning, to switch to. */
async function prepareHackathon(bucket: R2Bucket) {
  const { artifact, image } = media(bucket, examples[1].id);
  const [identities, page, owl] = await Promise.all([
    Promise.all(people.slice(0, 3).map(localIdentity)),
    artifact(board),
    image(smiley([190, 160, 255])),
  ]);
  return (store: Store) => {
    const { store: then, ago, say, readAll } = past(store);
    ago(5 * day);
    const [mina, leo, priya] = identities.map(person => then.addMember(person.id, person.name, "human", person.email));
    const pixel = then.addMember(id(), "Pixel", "agent");
    then.sql("INSERT INTO emoji VALUES(?,?)", "owl", owl);
    const general = then.sql<{ id: string }>("SELECT id FROM channels")[0].id;
    const build = then.createChannel("build", "What we’re making by Sunday");
    say(general, priya, 4 * day, "We’re in! 48 hours, three people and one agent.");
    say(general, mina, 4 * day - 30, "I’ll book the corner table. The one with the outlets.");
    const plan = say(build, leo, 2 * day, "Let’s keep one board everyone can see.");
    say(build, pixel, 2 * day - 5, "It’s in **Demo night board**. I’ll move things as you finish them.", { reply: plan.seq });
    then.publish(pixel, { channel: build, title: "Demo night board", format: "html", key: page });
    then.deliveries.create(leo.id, pixel.id, crypto.randomUUID());
    readAll([mina, leo, priya]);
    const done = say(build, priya, 90, "Backup recording is done. Three takes, one usable.");
    then.react(leo.id, done.seq, ":owl:");
  };
}
