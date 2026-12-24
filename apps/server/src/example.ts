import { addDays, defaultPreferences, type Identity, type ItemFields, type Member } from "@repo/shared";
import { digest, id } from "./db.ts";
import { landscape, pdf, recording, scenes, smiley, type Scene } from "./example-files.ts";
import { board, costs, firstPlan, guide, interviews, itinerary, kyotoStays, river, type Ids } from "./example-pages.ts";
import { savePage, upload, uploadAvatar } from "./files.ts";
import { addPhotos, suggest as suggestItem, tripState, updateLists } from "./lists.ts";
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
    html: (html: string) => savePage(bucket, space, html, "html", "artifact"),
    emailHtml: (html: string) => savePage(bucket, space, html, "html", "email"),
    page: (text: string) => savePage(bucket, space, text, "markdown", "artifact"),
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
      return then.post({ channel, author: who.id, origin: who.kind, clientId: id(), text, files: [], at: now, ...extra });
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

/** Real pictures, so the views look like they will with real places. */
const photo = (file: string) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=960`;

/** The next 12 April that is still some time away. */
function departure(today = new Date()) {
  const year = today.getUTCFullYear();
  return today.getUTCMonth() < 3 ? `${year}-04-12` : `${year + 1}-04-12`;
}

async function prepareTrip(bucket: R2Bucket) {
  const { html, emailHtml, page, image, portrait, attach } = media(bucket, examples[0].id);
  const start = departure();
  const on = (days: number) => addDays(start, days);
  // The pages name these, so they need their ids before the pages are saved.
  const ids = Object.fromEntries(([
    "stays", "machiya", "kamogawa", "guesthouse", "things", "inari", "uji", "yanaka", "temple", "bamboo", "food", "market", "okonomiyaki",
    "ramen", "nishiki", "canal", "ryokan", "lakeside", "jazz",
  ] satisfies (keyof Ids)[]).map(name => [name, id()])) as Ids;
  const restDay = id(), experiment = id(), hakoneNight = id(), sides = await html(river(ids));
  const [
    identities, first, second, budgetPage, kyoto, handbook, findings, demoEmail,
    photos, tickets, budget, huddle, minaPhoto, leoPhoto, scoutPhoto, happy, party,
  ] = await Promise.all([
    Promise.all(people.map(localIdentity)),
    page(firstPlan),
    page(itinerary(ids, photo("View of Mount Fuji from Lake Ashi.jpg"), restDay)),
    page(costs),
    page(kyotoStays(ids, [photo("Streets of Gion, Kyoto - Gion7709.jpg"), photo("Streets of Gion, Kyoto - Gion7712.jpg")]).replace("key=HTML", `key=${sides}`)),
    page(guide),
    page(interviews),
    emailHtml(`<div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;color:#18181b">
      <div style="border-bottom:1px solid #e4e4e7;padding-bottom:12px;margin-bottom:14px">
        <p style="margin:0;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#71717a">Demo Night</p>
        <h2 style="margin:4px 0 0;font-size:18px">Schedule &amp; Check-in</h2>
      </div>
      <p style="margin:0 0 12px">Doors open at <strong>5:00 PM</strong>. You’ll have <strong>3 minutes</strong> to show the prototype and <strong>2 minutes</strong> for questions.</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin:12px 0">
        <tr><td style="padding:6px 0;border-bottom:1px solid #f4f4f5;color:#71717a">5:00 PM</td><td style="padding:6px 0;border-bottom:1px solid #f4f4f5">Doors open &amp; AV check</td></tr>
        <tr><td style="padding:6px 0;border-bottom:1px solid #f4f4f5;color:#71717a">5:30 PM</td><td style="padding:6px 0;border-bottom:1px solid #f4f4f5">Live demos (3 min + 2 min Q&amp;A)</td></tr>
      </table>
      <p style="margin:12px 0 0;font-size:13px;color:#52525b">Please bring an <strong>HDMI adapter</strong>.</p>
    </div>`),
    attach(
      ["Lake Ashi.png", "image/png", landscape(scenes.morning, 960, 640)],
      ["From the ropeway.png", "image/png", landscape(scenes.autumn, 640, 800)],
      ["Last light.png", "image/png", landscape(scenes.dusk, 960, 540)],
    ),
    attach(["Tickets SFO–HND.pdf", "application/pdf", pdf("San Francisco to Tokyo, April 11")], ["Seats.png", "image/png", landscape(scenes.dusk, 640, 480)]),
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
    then.publish(scout, { channel: general, title: "How we work", key: handbook });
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
      { origin: "email", sender: "mina@example.invalid", html: demoEmail },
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
    const survey = say(product, scout, 1450, `@mina-park @leo-west Five customers said yes to a call. Pick what we try with them:\n\n:::poll several id=${experiment}\nWhat should we test first?\n- Faster setup\n- Team invites\n- Something else\n:::`, {
      reply: request.seq,
    });
    then.addPoll(experiment, true);
    then.votePoll(mina.id, experiment, "Team invites", true);
    then.votePoll(leo.id, experiment, "Team invites", true);
    then.votePoll(leo.id, experiment, "Faster setup", true);
    say(product, mina, 1440, "I want to see if they can invite someone without us explaining it.", { reply: survey.seq });
    say(product, scout, 1445 - hour, "All five interviews are in **Interview notes**. Three of them invited someone without help.");
    then.publish(scout, { channel: product, title: "Interview notes", key: findings });
    say(product, mina, 1300, "Huddle recording", { files: huddle });

    const flights = say(trip, leo, 1420, "Flights are booked! We land in Tokyo on April 12 and fly home from Osaka on the 21st. ✈️", { files: tickets });
    say(trip, tomas, 1390, "I put what we know so far in a spreadsheet. About ¥900,000 for four, before food.", { files: budget });

    ago(1380);
    then.setSetting("trip", "1");
    lists(leo, 1380,
      { op: "set-dates", dates: { start: on(0), end: on(9), startTime: "15:20", endTime: "17:45" } },
      { op: "schedule", add: { name: "Flight to Tokyo", type: "travel", details: { from: "SFO", to: "HND", number: "NH 107", duration: 670 }, price: 540000, currency: "JPY" },
        date: on(-1), time: "12:10", endTime: "15:20", zone: "America/Los_Angeles", endZone: "Asia/Tokyo", confirmed: true, ref: "K7QX2M",
        info: "Terminal G, bags drop closes at **11:10**. Seats 41A to 41D.", refs: [{ message: flights.seq, file: tickets[0].name }, { message: flights.seq, file: tickets[1].name }, { message: flights.seq }] },
      { op: "schedule", add: { name: "Flight home", type: "travel", details: { from: "KIX", to: "SFO", number: "UA 34", duration: 600 } },
        date: on(9), time: "17:45", endTime: "11:45", zone: "Asia/Tokyo", endZone: "America/Los_Angeles", confirmed: true, ref: "K7QX2M",
        refs: [{ message: flights.seq }] },
      ...([["Tokyo", 0, 3, 35.68, 139.76], ["Hakone", 3, 4, 35.23, 139.1], ["Kyoto", 4, 8, 35.01, 135.77], ["Osaka", 8, 9, 34.69, 135.5]] as const)
        .map(([name, from, to, lat, lng]) => ({ op: "schedule", add: { name, type: "city", lat, lng }, date: on(from), end: on(to) })),
      { op: "schedule", add: { name: "Romancecar to Hakone", type: "travel", details: { from: "Shinjuku", to: "Hakone-Yumoto", by: "Train", duration: 85 }, price: 2470, currency: "JPY" },
        date: on(3), time: "10:00", endTime: "11:25" },
      { op: "schedule", add: { name: "Shinkansen to Kyoto", type: "travel", details: { from: "Odawara", to: "Kyoto", by: "Train", duration: 125 } }, date: on(4), time: "11:08" },
    );
    const list = (name: string, kind: "one" | "several", type: string, trackDone = false, layout?: "cards" | "rows") =>
      lists(mina, 1370, { op: "add-list", name, kind, type, trackDone, ...(layout && { layout }) })[0].list!;
    /** Adds to a list and lets people vote on it: a letter each for Mina, Leo, Priya, Tomás and Jonah. */
    const levels = { m: "must", w: "want", i: "interested", o: "willing", n: "no" } as const;
    const add = (who: Member, minutes: number, target: string, votes: string, name: string, { as, photos, ...rest }: { as?: keyof Ids; photos?: string[] } & Record<string, unknown> = {}) => {
      const made = lists(who, minutes, { op: "add-item", list: target, name, ...rest })[0].item!, item = as ? ids[as] : made;
      if (as) then.sql("UPDATE list_items SET id=? WHERE id=?", item, made);
      if (photos) addPhotos(then, item, photos);
      humans.forEach((person, i) => {
        const level = levels[votes[i] as keyof typeof levels];
        if (level) lists(person, minutes, { op: "vote", item, level });
      });
      return item;
    };
    const hakone = list("Hakone stay", "one", "stay");
    const ryokan = add(scout, 1300, hakone, "mmw-w", "Ryokan with dinner", {
      as: "ryokan", compactDescription: "Riverside inn with rock baths & dinner.",
      summary: "A family-run inn above the river. Eight rooms, two baths cut into the rock and no television anywhere.",
      price: 88000, pricePerPerson: 22000, currency: "JPY", rating: 4.8, reviews: 412, place: "Hakone-Yumoto", lat: 35.2329, lng: 139.1069,
      photo: photo("Interior of a ryokan room (2999708441).jpg"), photos: [photo("Interior of a ryokan room (2999708441).jpg"), photo("Takanoyu Onsen Kaiseki Dinner.JPG")], details: { bedrooms: 2, beds: 4, baths: 1, checkIn: "15:00", checkOut: "10:00" },
      extras: [["Bath", "Shared hot spring"], ["", "Dinner at six"]], note: "Check in before dinner, or they start without us.",
    });
    const lakeside = add(scout, 1295, hakone, "iwin-", "Lakeside hotel", {
      as: "lakeside", compactDescription: "Mt. Fuji views over Lake Ashi, 2 baths.",
      summary: "Modern lakeside hotel facing Mount Fuji with spacious twin rooms, two bathrooms, and easy boat pier access.",
      lat: 35.2049, lng: 139.0253, price: 61000, currency: "JPY", rating: 4.3, reviews: 1280, place: "Moto-Hakone", photo: photo("Mount Fuji from Lake Ashi 20211202-1.jpg"), details: { bedrooms: 2, beds: 2, baths: 2 },
    });
    const cabin = add(leo, 1290, hakone, "nn-o-", "Forest cabin", {
      compactDescription: "Budget cedar cabin tucked in Sengokuhara woods.",
      note: "Cheap and quiet, but far from the train and no hot spring bath on site.",
      price: 34000, currency: "JPY", place: "Sengokuhara",
    });
    const booking = say(trip, mina, 1201, "Fwd: Your stay is confirmed (HK-20418)\n\nFrom: Reservations <stay@example.invalid>\nSubject: Your stay is confirmed (HK-20418)\n\nDear guests,\n\nWe look forward to welcoming four of you for one night.\n\nCheck-in: 15:00 to 17:30\nDinner: 18:00, in your room\nPaid: ¥44,000\nDue on arrival: ¥44,000 in cash\n\nThe shuttle leaves the station every 20 minutes from stop 3.\nChange or cancel: <https://example.invalid/booking/HK-20418>", { origin: "email", sender: "mina@example.invalid" });
    lists(mina, 1200,
      { op: "set-state", item: lakeside, state: "backup" },
      { op: "set-trashed", item: cabin, trashed: true },
      { op: "schedule", item: ryokan, date: on(3), end: on(4), time: "15:00", confirmed: true, ref: "HK-20418",
        info: "Take the shuttle from **stop 3** at Hakone-Yumoto station. Still to pay: **¥44,000 in cash**. Dinner is at 18:00 sharp.", refs: [{ message: booking.seq }] },
    );

    const kyotoList = ids.stays;
    then.sql("UPDATE lists SET id=? WHERE id=?", kyotoList, list("Kyoto stay", "one", "stay", false, "rows"));
    add(scout, 1250, kyotoList, "wi-w-", "Machiya by the canal", {
      as: "machiya", lat: 35.0055, lng: 135.7747,
      compactDescription: "Restored 1890 wooden townhouse in Gion with private garden.",
      summary: "A wooden townhouse from 1890 with a small garden, a kitchen and five futons.",
      note: "Everyone gets their own room steps from Shirakawa canal; narrow stairs and one shared bath.",
      extras: [["Vibe", "Historic Gion"], ["Garden", "Private courtyard"]],
      price: 172000, pricePerPerson: 43000, currency: "JPY", rating: 4.9, reviews: 87, place: "Gion", photo: photo("Streets of Gion, Kyoto - Gion7709.jpg"),
      photos: [photo("Streets of Gion, Kyoto - Gion7709.jpg"), photo("Streets of Gion, Kyoto - Gion7712.jpg"), photo("Yasaka-dori early morning with street lanterns and the Tower of Yasaka (Hokan-ji Temple), Kyoto, Japan.jpg")],
      details: { bedrooms: 3, beds: 5, baths: 1, checkIn: "16:00", checkOut: "11:00" },
    });
    add(scout, 1248, kyotoList, "-mwi-", "Hotel Kamogawa", {
      as: "kamogawa", lat: 35.0045, lng: 135.7703,
      compactDescription: "Central Kawaramachi hotel with 2 baths & elevator access.",
      summary: "Reliable riverfront hotel near subway lines, luggage storage, and late-night food.",
      note: "Cheaper and has two full baths plus front desk luggage forwarding, though rooms feel standard.",
      extras: [["Transit", "3 min to subway"], ["Luggage", "Front desk storage"]],
      price: 148000, currency: "JPY", rating: 4.4, reviews: 2031, place: "Kawaramachi",
      photo: photo("Yasaka-dori early morning with street lanterns and the Tower of Yasaka (Hokan-ji Temple), Kyoto, Japan.jpg"),
      photos: [photo("Yasaka-dori early morning with street lanterns and the Tower of Yasaka (Hokan-ji Temple), Kyoto, Japan.jpg"), photo("Streets of Gion, Kyoto - Gion7712.jpg")],
      details: { bedrooms: 2, beds: 4, baths: 2 },
    });

    const food = list("Food", "several", "food", true);
    const market = add(priya, 1240, food, "mwmww", "Tsukiji outer market", {
      as: "market", rating: 4.2, reviews: 51200, priceLevel: 2,
      compactDescription: "Morning sushi & street stalls.",
      place: "Tsukiji", lat: 35.6655, lng: 139.7707, photo: photo("Tsukiji Outer Market 2.jpg"),
      details: { cuisine: "Seafood", days: ["mon", "tue", "thu", "fri", "sat"], hours: "5:00–14:00" }, note: "Go hungry and early before tour buses hit around 9:30.",
    });
    const okonomiyaki = add(leo, 1235, food, "wm-iw", "Okonomiyaki in Namba", {
      as: "okonomiyaki", compactDescription: "Savory pancakes grilled at the counter.",
      note: "Sizzling cabbage-and-pork pancakes cooked right on the iron griddle in front of you.",
      lat: 34.6655, lng: 135.5019, rating: 4.4, reviews: 3120, photo: photo("Okonomiyaki 001.jpg"), pricePerPerson: 1500, currency: "JPY", place: "Namba", details: { cuisine: "Okonomiyaki" },
    });
    add(tomas, 1230, food, "-imwo", "Ramen after midnight", {
      as: "ramen", compactDescription: "Rich tonkotsu bowls open until 4 AM.",
      note: "Tiny 8-seat ticket-machine shop ideal for a jet-lagged late night bowl.",
      photo: photo("Bowl of ramen.jpg"), pricePerPerson: 1100, currency: "JPY", details: { cuisine: "Ramen", hours: "18:00–4:00" },
    });
    add(jonah, 1225, food, "no-nm", "Twelve-course tasting menu", {
      compactDescription: "Splurge seasonal kaiseki dinner for four.",
      note: "Twelve seasonal courses with sake pairings; requires booking a month out and eats a big chunk of budget.",
      price: 160000, pricePerPerson: 40000, currency: "JPY",
    });
    lists(priya, 1220, { op: "set-state", item: market, state: "pick" });
    const snack = add(mina, 1215, food, "ww---", "Airport onigiri", { pricePerPerson: 3, currency: "USD" });
    lists(mina, 1210, { op: "set-done", item: snack, done: true });

    const things = list("Things to do", "several", "activity");
    const inari = add(mina, 1210, things, "mmwwi", "Fushimi Inari at sunrise", {
      as: "inari", rating: 4.6, reviews: 78400,
      place: "Fushimi", lat: 34.9671, lng: 135.7727, photo: photo("Torii path with lantern at Fushimi Inari Taisha Shrine, Kyoto, Japan.jpg"), details: { days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], duration: 150 },
    });
    const uji = add(mina, 1205, things, "mw-iw", "Tea in Uji", { as: "uji", lat: 34.8894, lng: 135.8077, rating: 4.5, reviews: 2140, photo: photo("Matcha.jpg"), place: "Uji", details: { hours: "10:00–16:30", duration: 180 }, href: "https://www.japan-guide.com/e/e3923.html" });
    const yanaka = add(leo, 1200, things, "iw-w-", "Walk through Yanaka", { as: "yanaka", type: "place", lat: 35.7276, lng: 139.7656, rating: 4.3, reviews: 6100, place: "Yanaka", details: { kind: "Old quarter" } });
    add(jonah, 1195, things, "-nioi", "Sumo practice", { price: 48000, currency: "JPY", details: { hours: "7:30–10:00" } });
    add(priya, 1190, things, "wiwm-", "Day hike on the Nakasendo", { note: "8 km between Magome and Tsumago, mostly downhill." });

    // Found while someone looked around. They wait out of the way until somebody wants one.
    const suggest = (as: keyof Ids, into: string, name: string, type: "food" | "activity" | "place", fields: ItemFields) =>
      suggestItem(then, scout, { id: ids[as], name, list: into, tried: true, found: { name, type, fields, photos: [] } });
    ago(900);
    suggest("temple", things, "Kinkaku-ji", "place", { place: "Kita", lat: 35.0394, lng: 135.7292, rating: 4.5, reviews: 62300, price: 500, currency: "JPY", photo: photo("Kinkaku-ji in November 2016 -02.jpg"), details: { kind: "Temple" } });
    suggest("bamboo", things, "Arashiyama bamboo grove", "place", { place: "Arashiyama", lat: 35.017, lng: 135.6717, rating: 4.3, reviews: 24800, photo: photo("Bamboo Forest, Arashiyama, Kyoto, Japan.jpg"), details: { kind: "Park" } });
    suggest("canal", things, "Dotonbori after dark", "place", { place: "Namba", lat: 34.6687, lng: 135.5013, rating: 4.4, reviews: 91000, photo: photo("Dotonbori, Osaka, at night, November 2016.jpg"), details: { kind: "Street" } });
    suggest("nishiki", food, "Nishiki market", "food", { place: "Nakagyo", lat: 35.005, lng: 135.7649, rating: 4.2, reviews: 47800, priceLevel: 2, photo: photo("Nishiki market Kyoto hdsr 2019 06 02 9999 31.jpg"), details: { cuisine: "Street food" } });

    const packing = list("Packing", "several", "task", true);
    for (const [name, done, owner, due] of [
      ["Passports", true, mina, -20], ["Rail passes", true, leo, -14], ["Plug adapters", false, tomas, -3], ["Rain jackets", false, priya, -1],
    ] as const) {
      const item = add(tomas, 1180, packing, "", name, { details: { owner: owner.id, due: on(due) } });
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

    // What people propose, which waits on the itinerary until someone accepts it.
    const planOf = (item: string, date: string) => tripState(then, mina.id).lists.flatMap(({ items }) => items).find(({ id }) => id === item)!.plans!.find(plan => plan.date === date)!.id;
    const ideas = say(trip, mina, 51, "@scout What would you do with the days that are still empty? Mornings are best for us.");
    lists(scout, 50,
      { op: "propose", item: ids.nishiki, date: on(6), time: "11:00", endTime: "12:30", note: "Lunch is the whole point", message: ideas.seq },
      { op: "propose", item: ids.bamboo, date: on(6), time: "08:00", endTime: "09:30", note: "Empty before nine", message: ideas.seq },
      { op: "propose", item: ids.temple, date: on(6), time: "15:00", note: "The gold is best in low sun", message: ideas.seq },
      { op: "propose", add: { name: "Great Buddha of Kamakura", type: "place", lat: 35.3167, lng: 139.5358, place: "Kamakura" }, date: on(2), time: "10:00", option: "Kamakura", note: "An hour by train, and the sea after", message: ideas.seq },
      { op: "propose", add: { name: "Komachi street food", type: "food", place: "Kamakura", lat: 35.3225, lng: 139.5526 }, date: on(2), time: "13:00", option: "Kamakura", message: ideas.seq },
      { op: "propose", add: { name: "Toshogu shrine", type: "place", lat: 36.758, lng: 139.5988, place: "Nikko" }, date: on(2), time: "10:30", option: "Nikko", note: "Two hours each way, but nothing else looks like it", message: ideas.seq },
    );
    lists(leo, 45, { op: "propose", plan: planOf(uji, on(7)), date: on(5), time: "13:00", note: "Right after the shrine, on the same train line" });
    lists(priya, 40, { op: "propose", plan: planOf(yanaka, on(2)), remove: true, note: "we walk there the day before" });

    say(trip, scout, 49, `I put some ideas on the itinerary. Take what you like, right here or there.\n\n:::items days from=${on(5)} to=${on(6)}\n:::`, { reply: ideas.seq });

    const route = say(trip, mina, 70, "@scout Can you sketch out our route? I’d love to see Kyoto without rushing.");
    const firstPass = say(
      trip,
      scout,
      63,
      "I’ve put a first pass in **Itinerary**. Four nights in Tokyo, four in Kyoto and one in Osaka.",
      { reply: route.seq },
    );
    const initial = then.publish(scout, { channel: trip, title: "Itinerary", key: first });
    const followup = say(trip, mina, 58, "Could we squeeze in a half-day tea trip to Uji while we’re in Kyoto?", {
      thread: firstPass.seq,
    });
    say(trip, scout, 56, "Definitely — Uji is 25 minutes from Kyoto Station by train. I’ll slot it into an afternoon on day 7.", {
      thread: firstPass.seq,
      reply: followup.seq,
    });
    say(trip, leo, 52, "Count me in for Uji matcha. 🍵", { thread: firstPass.seq });
    say(trip, jonah, 44, "Found these from my last time there. It was 12°C in April, so bring a layer.", { files: photos });
    const move = say(trip, priya, 42, "@scout How do we get from Tokyo to Kyoto, and what is open when we arrive?");
    say(trip, scout, 40, `Take the train. The others only look cheaper:

- **Shinkansen (take this one):** Two hours and fifteen minutes from Tokyo Station, with a seat and room for bags. Sit on the right side for Mount Fuji, about forty minutes in.
- **Night bus:** Half the price, but nobody sleeps, and we would lose the first morning to a nap at the hotel.
- **Flying:** One hour in the air and almost four from door to door, since both airports are far out.

| | **Train** | Night bus | Flight |
| --- | --- | --- | --- |
| Door to door | 3 h | 9 h | 4 h |
| Each | ¥14,000 | ¥7,000 | ¥16,000 |
| Good for | Views and lunch on board | Saving a hotel night | Points |

What is open that week:

| Place | Mon | Tue | Wed | Thu | Fri | Sat | Sun |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Nijō Castle | 9–5 | closed | 9–5 | 9–5 | 9–5 | 9–5 | 9–5 |
| Manga museum | 10–5 | closed | closed | 10–5 | 10–5 | 10–5 | 10–5 |
| Nishiki | 10–6 | 10–6 | some | 10–6 | 10–6 | 10–6 | 10–6 |

| Neighborhood | Good for | Watch out | Beds |
| --- | --- | --- | ---: |
| **Higashiyama** | Temples before breakfast and quiet lanes at night | Steep, and the buses are full by ten | 5 |
| Downtown | Dinner, the market and both subway lines | Loud until late on weekends | 4 |`, { reply: move.seq });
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
    say(trip, scout, 12, `Hakone fits nicely on day four, and the train goes straight there from Shinjuku. I’d book the ryokan:

:::items compare show=price,rating,bedrooms,votes
- [Ryokan with dinner](?item=${ids.ryokan})
- [Lakeside hotel](?item=${ids.lakeside})
:::

:::poll one id=${hakoneNight}
Dinner at the ryokan is at six. Good for everyone?
- Yes, we’ll be there
- Too early for me
:::`, { reply: stay.seq });
    then.addPoll(hakoneNight, false);
    then.votePoll(leo.id, hakoneNight, "Yes, we’ll be there", true);
    then.votePoll(priya.id, hakoneNight, "Yes, we’ll be there", true);
    then.addPoll(restDay, false);
    then.votePoll(jonah.id, restDay, "April 18, middle of Kyoto", true);
    then.votePoll(tomas.id, restDay, "April 18, middle of Kyoto", true);
    then.votePoll(leo.id, restDay, "No day off, we sleep on the plane", true);
    then.publish(scout, { ...initial, key: second });
    then.publish(scout, { channel: trip, title: "What it costs", key: budgetPage });
    then.publish(scout, { channel: trip, title: "Kyoto", key: kyoto, html: [sides] });
    add(tomas, 10, kyotoList, "---w-", "Higashiyama guesthouse", {
      as: "guesthouse", compactDescription: "Cheapest Kyoto stay in historic lane, one shared dorm-style room.",
      note: "Unbeatable price in prime Higashiyama near temples, though everyone shares one bedroom and one bath.",
      lat: 34.9966, lng: 135.7808, details: { bedrooms: 1, beds: 5, baths: 1 }, price: 96000, currency: "JPY", rating: 4.1, reviews: 334, place: "Higashiyama",
      photo: photo("Pedestrian road with pavements and paper umbrellas, Higashiyama-ku, Kyoto, Japan, early morning.jpg"),
      photos: [photo("Pedestrian road with pavements and paper umbrellas, Higashiyama-ku, Kyoto, Japan, early morning.jpg"), photo("Streets of Gion, Kyoto - Gion7709.jpg")],
    });
    add(priya, 9, things, "--m--", "Night at a jazz kissa", { as: "jazz", place: "Shinjuku", note: "No talking while the record plays." });
    say(trip, priya, 8, `@mina-park I added a jazz bar to [Things to do](?list=${things}). Can you vote before Friday?`);
    say(trip, scout, 7, `Three more for the free afternoon in Kyoto. None of them is on a list yet:

:::items strip
- [Kinkaku-ji](?item=${ids.temple}) — golden, crowded, worth it once
- [Arashiyama bamboo grove](?item=${ids.bamboo}) — go before eight
- [Nishiki market](?item=${ids.nishiki}) — eat your way through lunch
- [Fushimi Inari at sunrise](?item=${ids.inari}) — already planned for the 17th
:::`);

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
  const { html, page, image } = media(bucket, examples[1].id);
  const boardKey = await html(board);
  const [identities, boardPage, owl] = await Promise.all([
    Promise.all(people.slice(0, 3).map(localIdentity)),
    page(`:::html key=${boardKey}\n:::`),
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
    then.publish(pixel, { channel: build, title: "Demo night board", key: boardPage, html: [boardKey] });
    then.deliveries.create(leo.id, pixel.id, crypto.randomUUID());
    readAll([mina, leo, priya]);
    const done = say(build, priya, 90, "Backup recording is done. Three takes, one usable.");
    then.react(leo.id, done.seq, ":owl:");
  };
}
