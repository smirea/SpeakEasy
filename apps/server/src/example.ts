import type { Identity, Member } from "@repo/shared";
import { digest, id } from "./db.ts";
import { savePage } from "./files.ts";
import type { Post, Store } from "./store.ts";

export const example = { id: "deca000000000001", name: "SpeakEasy", people: ["Mina Park", "Leo West"] };

export async function localIdentity(value: string): Promise<Identity> {
  const clean = value.normalize("NFC").trim().replace(/\s+/g, " ");
  const key = clean.toLowerCase();
  const name = example.people.find(person => person.toLowerCase() === key) ?? clean;
  const id = (await digest("local:" + key)).slice(0, 16);
  return { id, name, email: `test+${id}@example.invalid` };
}

// Prepare all R2 objects before inserting the example in a single SQLite transaction.
export async function prepareExample(bucket: R2Bucket) {
  const artifact = (html: string) => savePage(bucket, example.id, html, "html", "artifact");
  const card = (html: string) => savePage(bucket, example.id, html, "html", "card");
  const notes = (text: string) => savePage(bucket, example.id, text, "markdown", "artifact");
  const [people, first, second, hotels, choice, interview] = await Promise.all([
    Promise.all(example.people.map(localIdentity)),
    notes(
      "# Ten days in Japan\n\n- **Days 1–4** · Tokyo\n- **Days 5–8** · Kyoto\n- **Days 9–10** · Osaka\n\n## Still open\n\nCan we fit in a night at a hot spring?",
    ),
    artifact(itinerary),
    notes(bookings),
    card(question("Where should we stay in Hakone?", ["Ryokan with dinner", "Lakeside hotel"])),
    card(question("What should we test first?", ["Faster setup", "Team invites", "Something else"])),
  ]);
  return (store: Store) => {
    const trip = store.createChannel("japan-trip", "Ten days in Japan · April 12–21");
    const product = store.createChannel("founders", "Product interviews and decisions");
    const hack = store.createChannel("hackathon", "One weekend to build a prototype");
    const [mina, leo] = people.map(person => store.addMember(person.id, person.name, "human", person.email));
    const scout = store.addMember(id(), "Scout", "agent");
    const patch = store.addMember(id(), "Patch", "agent");
    const dm = store.direct(scout, patch.id);
    function say(channel: string, who: Member, minutes: number, text: string, extra?: Partial<Post>) {
      return store.post({
        channel,
        author: who.id,
        origin: who.kind,
        clientId: id(),
        text,
        files: [],
        card: null,
        at: store.now() - minutes * 60000,
        ...extra,
      });
    }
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
    const request = say(product, leo, 1455, "@scout Can you interview us separately about onboarding, then compare notes here?");
    const survey = say(product, scout, 1450, "@mina-park @leo-west What would you like to learn from the next five customers?", {
      reply: request.seq,
      card: { key: interview, title: "Choose an experiment", height: 76 },
    });
    say(product, mina, 1440, "I want to see if they can invite someone without us explaining it.", { reply: survey.seq });
    say(trip, leo, 1420, "Flights are booked! We land in Tokyo on April 12 and fly home from Osaka on the 21st. ✈️");
    const route = say(trip, mina, 70, "@scout Can you sketch out our route? I’d love to see Kyoto without rushing.");
    const firstPass = say(
      trip,
      scout,
      63,
      "I’ve put a first pass in **Itinerary**. Four nights in Tokyo, four in Kyoto and one in Osaka.",
      { reply: route.seq },
    );
    const followup = say(trip, mina, 58, "Could we squeeze in a half-day tea trip to Uji while we’re in Kyoto?", {
      thread: firstPass.seq,
    });
    say(trip, scout, 56, "Definitely — Uji is 25 minutes from Kyoto Station by train. I’ll slot it into an afternoon on day 7.", {
      thread: firstPass.seq,
      reply: followup.seq,
    });
    say(trip, leo, 52, "Count me in for Uji matcha. 🍵", { thread: firstPass.seq });
    const idea = say(trip, leo, 35, "Could we trade one night in Tokyo for a hot spring somewhere in the mountains?");
    store.react(mina.id, idea.seq, "❤️");
    const vote = say(trip, mina, 22, "Yes! How about Hakone? We could take the train straight from Shinjuku.", {
      reply: idea.seq,
    });
    store.react(leo.id, vote.seq, "🙌");
    say(trip, scout, 12, "Hakone fits nicely on day four. I’ve updated the itinerary and added two places to stay.", {
      reply: vote.seq,
      card: { key: choice, title: "Choose a stay in Hakone", height: 76 },
    });
    const initial = store.publish(scout, { channel: trip, title: "Itinerary", format: "markdown", key: first });
    store.publish(scout, { ...initial, format: "html", key: second });
    store.publish(scout, { channel: trip, title: "Stays", format: "markdown", key: hotels });
    // Sample agents start without credentials. Their owner can issue a token later.
    store.deliveries.create(mina.id, scout.id, crypto.randomUUID());
    store.deliveries.create(leo.id, patch.id, crypto.randomUUID());
  };
}

function question(title: string, choices: string[]) {
  return `<style>
    body{padding:2px 0 4px}
    strong{display:block;margin-bottom:10px;font-weight:600;letter-spacing:-.01em}
    div{display:flex;gap:8px;flex-wrap:wrap}
    button{background:var(--accent-soft);border:1px solid transparent;color:var(--accent);border-radius:8px;
      padding:7px 13px;font-size:13px;font-weight:570;cursor:pointer;transition:border-color 120ms,scale 140ms}
    button:hover,button:focus-visible{border-color:currentColor}
    button:active{scale:.97}
  </style><strong>${title}</strong><div>${choices
    .map(choice => `<button onclick="window.speakeasy.draft('My pick is ' + this.textContent + '.')">${choice}</button>`)
    .join("")}</div>`;
}

const bookings = `# Where to stay

**Nine nights** · April 12–21

| Check-in | Base | Nights |
| --- | --- | ---: |
| Apr 12 | Tokyo · Shinjuku | 3 |
| Apr 15 | Hakone | 1 |
| Apr 16 | Kyoto · Gion | 4 |
| Apr 20 | Osaka · Namba | 1 |

## Hakone shortlist

**Ryokan with dinner**
Tatami rooms, a shared hot spring and dinner at six. Allow time to check in before the meal.

**Lakeside hotel**
Lake views and a flexible arrival. We would need to make our own dinner plans.

## Before booking

- [ ] Settle on a room budget
- [ ] Check cancellation windows
- [ ] Confirm whether everyone wants a shared room`;

const itinerary = `<style>
  main{padding:clamp(18px,5.5vw,40px);max-width:830px;margin:auto}
  .hero{border-radius:14px;display:block;width:100%;height:clamp(125px,36vw,246px);margin-bottom:25px}
  small{font-size:11px;letter-spacing:.13em;font-weight:650;color:var(--accent);text-transform:uppercase}
  h1{font:normal clamp(30px,7vw,46px)/1.16 Georgia,serif;letter-spacing:-.045em;margin:6px 0 9px}
  p{color:var(--muted-foreground);font-size:14px;margin:4px 0;line-height:1.55}
  section{margin-top:25px;border-top:1px solid var(--line)}
  article{display:grid;grid-template-columns:44px 1fr;align-items:start;gap:16px;padding:19px 0 18px;border-bottom:1px solid var(--line)}
  b{display:block;color:var(--accent);background:var(--accent-soft);font-size:11px;line-height:1.3;font-weight:600;border-radius:10px;padding:8px 0;text-align:center}
  b span{display:block;font-size:17px;font-weight:590}
  h2{font-size:16px;line-height:1.45;letter-spacing:-.02em;margin:0;font-weight:625}
  @media(max-width:355px){article{gap:12px}p{font-size:13px}}
</style>
<main>
<svg class="hero" aria-label="Mount Fuji across a quiet lake" viewBox="0 0 600 250" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
 <defs>
  <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#f9d6ac"/><stop offset="1" stop-color="#fff3ce"/></linearGradient>
  <linearGradient id="lake" x2="0" y2="1"><stop stop-color="#a2ccbb"/><stop offset="1" stop-color="#569b98"/></linearGradient>
  <path id="pine" d="M0 0l-8 18 5-1-9 14 7-2-11 16 12-4-13 15 15-3-1 9h6l-1-10 14 3-11-14 10 3-9-16 7 3-9-15 5 2Z"/>
 </defs>
 <path fill="url(#sky)" d="M0 0h600v180H0z"/>
 <circle fill="#f78959" cx="408" cy="76" r="42"/>
 <path fill="#fff1da" d="M15 52h224l-60-6h-50l-36-5zM338 89h233l-94-5-24-6-61 7zM18 103h241l-77-4-31-7-83 6z"/>
 <path fill="#bea299" d="M0 150l68-20 12 4 52-25 80 35 87-25 77 8 60-26 56-6 70-39 38-9v118H0z"/>
 <path fill="#557e87" d="M50 165q103-36 168-71l62-47 20-1q16 12 27 24 55 48 179 95Z"/>
 <path fill="#789a9b" d="M106 162l157-78 31-35 8 5-18 27 20-7-33 35-45 23-20 29Z"/>
 <path fill="#fdf0ce" d="M195 107q32-16 85-60l20-1q31 30 67 54l-45-18 8 11-27-19-9 13-2-18-29 26 4-13-39 19 15-14Z"/>
 <path fill="#417477" d="M0 99q46 1 78 20l24-4 40 23 56-10 44 13 60 4 23 10 62-18 26 2 52-16 46 6 89-25v76H0z"/>
 <path fill="#2c5e5b" d="M0 130l72 8 18-6 46 13 55 1 52 14 42-3 66 6 114-9 135-27v53H0z"/>
 <path fill="url(#lake)" d="M0 165h600v85H0z"/>
 <g stroke="#f4e7b4" stroke-width="3" stroke-linecap="round" opacity=".85">
  <path d="M163 166h325m-121 7h64m-30 8h70m-122 5h58m-26 10h52m-17 6h29m-68 9h35m-8 12h37M208 187h50m-89 14h24"/>
 </g>
 <path fill="#184843" d="M0 137l69 26 69 6 25 4-84 6 96 7-112 21 24 43H0zM600 138l-102 31 51 7-32 6 83 7z"/>
 <g fill="#184843">
  <use href="#pine" transform="translate(12 65) scale(1.9)"/><use href="#pine" transform="translate(51 86) scale(1.35)"/>
  <use href="#pine" transform="translate(74 112) scale(1.1)"/><use href="#pine" transform="translate(98 132) scale(.7)"/>
  <use href="#pine" transform="translate(582 71) scale(1.8)"/><use href="#pine" transform="translate(550 115) scale(1)"/>
 </g>
 <path fill="#c85037" d="M108 137h11l-3 81h-14zM179 137h11l6 81h-13zM87 151h123v7H87zM80 128q70 8 138 0l-8 11H88zM143 137h12v18h-12z"/>
 <path fill="#143d3a" d="M70 119q81 14 157 0l-5 11q-72 11-147 0zM103 208h15v13h-17zM181 208h15l2 13h-17z"/>
 <path fill="#113b37" d="M0 188l82 23 44 9 75-4 62 12-75 7 112 15H0zM600 197l-97 21-73 7 34 5-110 20h246z"/>
 <path fill="#143d3a" d="M338 201h32l-8 5h-18zM352 198l4-6 3 6z"/>
 <path stroke="#173e3b" fill="none" stroke-width="2" d="M462 40l8 4 6-6m7 13 6 3 6-5m-338 23 7 4 8-5"/>
</svg>
<small>April 12 – 21 · 9 nights</small>
<h1>Ten days in Japan</h1>
<p>Tokyo &nbsp;→&nbsp; Hakone &nbsp;→&nbsp; Kyoto &nbsp;→&nbsp; Osaka</p>
<section>
 <article><b>APR<span>12</span></b><div><h2>Tokyo · 3 nights</h2><p>Settle into Shinjuku. Spend a morning at the fish market, wander through Yanaka and save an evening for the tiny bars of Golden Gai.</p></div></article>
 <article><b>APR<span>15</span></b><div><h2>Hakone · 1 night</h2><p>Take the direct train from Shinjuku. Walk the lakeshore, then slow down for a hot spring soak and dinner at the inn.</p></div></article>
 <article><b>APR<span>16</span></b><div><h2>Kyoto · 4 nights</h2><p>Start early at Fushimi Inari. Leave a day for the river in Arashiyama and an afternoon for tea in Uji.</p></div></article>
 <article><b>APR<span>20</span></b><div><h2>Osaka · 1 night</h2><p>Find okonomiyaki in Namba and walk along the canal after dark. Fly home the following afternoon.</p></div></article>
</section>
</main>`;
