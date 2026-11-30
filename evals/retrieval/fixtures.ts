/**
 * Small notebooks with known facts, for measuring retrieval. US English.
 *
 * What the fixtures are built to exercise, on purpose:
 *  - a table (budget) and bullet lists (schedule, planting calendar);
 *  - a long guide that becomes several chunks (irrigation);
 *  - two near-duplicate documents that differ in a few facts (the March and
 *    April minutes), so the right one has to win;
 *  - a one-line source that becomes a single tiny chunk (hotline);
 *  - words shared across sources ("water", "budget", "schedule"), and a second
 *    notebook that reuses them, to prove one notebook never answers for another.
 *
 * Every fact a question asks about is quoted word for word in `questions.ts`,
 * and a test checks that each quote still appears in a chunk of its source.
 */

export type FixtureSource = { key: string; title: string; text: string };
export type FixtureNotebook = { key: string; title: string; sources: FixtureSource[] };

const garden: FixtureNotebook = {
  key: "garden",
  title: "Riverside Community Garden Pilot",
  sources: [
    {
      key: "budget",
      title: "Pilot budget",
      text: `Riverside Community Garden Pilot: budget for the first season

| Line item | Cost | Notes |
| --- | --- | --- |
| Raised bed lumber (24 beds) | $1,820 | Cedar, 4 ft by 8 ft |
| Drip irrigation kit | $640 | Covers all 24 beds |
| Soil and compost | $950 | 38 cubic yards delivered |
| Hand tools and wheelbarrows | $410 | Shared tool shed |
| Signage and fencing | $120 | Entrance sign only |
| Water meter connection | $380 | One-time city fee |

Total request: $4,320. A 10% contingency of $432 is held back by the Parks Foundation until July.

Funding comes from the Riverside Neighborhood Fund ($3,000) and the Parks Foundation ($1,320).`,
    },
    {
      key: "irrigation",
      title: "Drip irrigation guide",
      text: `How the drip system works. The system waters each raised bed through two emitter lines that run the length of the bed. Each emitter delivers 1.5 gallons per hour, so a bed with twenty emitters receives about thirty gallons in an hour. A timer at the water meter opens the supply valve, and a pressure regulator keeps the lines at a steady twenty-five pounds per square inch so that the beds at the far end of the garden get as much water as the ones near the meter. Because the water goes straight to the soil, very little is lost to evaporation or runoff, and the leaves stay dry, which helps prevent mildew on squash and tomatoes.

Watering schedule. Water at 6 a.m. for 20 minutes on Monday, Wednesday and Friday during June, July and August, when the beds dry out fastest. In April, May and September, reduce watering to Tuesday and Friday only, because the soil holds moisture longer in cooler weather. Never water in the afternoon sun: droplets and hot soil waste water, and an evening cycle can leave the surface damp overnight, which invites slugs. Volunteers who find a bed that is still wet from the last cycle should skip the manual check and note it in the garden logbook instead.

Frost and winter care. Shut off the system and drain the lines when the overnight low is forecast below 34°F. Open the drain caps at the end of each line, leave them open until spring, and store the timer indoors. Water left in the lines can freeze, split the tubing and crack the fittings, and a split line usually goes unnoticed until the first watering of the next season, when an entire bed floods or stays dry.

Zones and valves. The garden is divided into three zones of eight beds each, and every zone has its own valve in a green box at the end of the main path. Zone 1 covers beds 1 through 8 nearest the gate, zone 2 covers beds 9 through 16 along the fence, and zone 3 covers beds 17 through 24 by the compost area. Only the garden coordinator opens a valve by hand, and only to test a zone after a repair. During a manual test, run the zone for two minutes, walk the whole line, and look for wet patches that point to a loose fitting. Close the valve before leaving, because an open zone keeps running until the timer's next cycle shuts it off.

Spring start-up. Start the system in mid-April, once the overnight low has stayed above 40°F for a week. Reinstall the timer, close the drain caps, and run each zone for five minutes with the end caps open to flush out winter debris. Then close the end caps, check every connection for drips, and replace any emitter that does not deliver a steady stream. The first full cycle of the season should be watched by two volunteers, who note the pressure at the farthest bed in the garden logbook.

Maintenance. Clean the inline filter every first Saturday of the month: unscrew the housing, rinse the screen with a hose and check the rubber seal. Replace the pressure regulator every two years. If a bed stays dry, check the emitter line for kinks, then flush the end cap for ten seconds to clear grit. Record every repair in the garden logbook with the bed number and the date, so that repeated problems on one bed can be traced to a cause.`,
    },
    {
      key: "schedule",
      title: "Volunteer schedule",
      text: `Volunteer shifts at the Riverside garden

- Saturday work party: 8:00 a.m. to 11:00 a.m., led by Maria Lopez
- Wednesday evening watering check: 5:30 p.m. to 7:30 p.m., led by Devon Park
- Sunday tool shed hours: 1:00 p.m. to 3:00 p.m., led by Priya Shah
- First Saturday of each month: filter cleaning crew, 7:30 a.m. to 9:00 a.m.

New volunteers should arrive 15 minutes early for a safety walkthrough. Closed-toe shoes are required on every shift.`,
    },
    {
      key: "minutes-march",
      title: "Board minutes, March 12",
      text: `Board minutes, March 12. Present: Maria Lopez, Devon Park, Priya Shah, Tom Reyes and two community members. The board approved a first-season budget of $4,200 and a plot fee of $25 per household. Delivery of lumber is scheduled for April 6. A motion to open plot applications on March 20 passed 5 to 1. The next board meeting is on April 9 at the Riverside library.`,
    },
    {
      key: "minutes-april",
      title: "Board minutes, April 9",
      text: `Board minutes, April 9. Present: Maria Lopez, Devon Park, Priya Shah, Tom Reyes and two community members. The board revised the first-season budget to $4,320 after the water meter connection fee was added, and raised the plot fee to $30 per household. Delivery of lumber moved to April 20. A motion to close plot applications on May 1 passed 6 to 0. The next board meeting is on May 14 at the Riverside library.`,
    },
    {
      key: "faq",
      title: "Frequently asked questions",
      text: `Can children help in the garden? Children under 12 must be accompanied by an adult at all times.

Can I keep what I grow? Yes. Each household keeps the harvest from its own plot and shares the herb bed with everyone.

What happens when it rains? Work parties go ahead in light rain and are canceled for lightning. Check the pilot hotline before you leave home.

Is the garden accessible? Two raised beds are built at wheelchair height, and the main path is paved.`,
    },
    {
      key: "hotline",
      title: "Contact card",
      text: `Pilot hotline: 555-0142, open 9 a.m. to 5 p.m. on weekdays.`,
    },
    {
      key: "plants",
      title: "Planting calendar",
      text: `Planting calendar (zone 7)

- Tomatoes: transplant after May 10; they need deep watering twice a week
- Lettuce: sow in early April; it keeps best with light daily watering
- Beans: sow after May 15; water at the base, not on the leaves
- Squash: sow after May 20; each hill needs about 1 inch of water per week
- Garlic: plant in October; no watering after July`,
    },
    {
      key: "background",
      title: "Neighborhood background",
      text: `The Riverside neighborhood sits between the old rail line and the river, and for most of the twentieth century the lot that is now the garden was a lumber yard. When the yard closed in 1994 the land was left fenced and empty, and neighbors began leaving potted plants along the fence. By 2019 a petition with four hundred signatures asked the city to turn the lot into something the neighborhood could use, and the city agreed to lease it for one dollar a year.

The neighborhood has about 2,300 households. Roughly a third rent their homes, many in the brick apartment buildings along Mill Street, and few of those households have any outdoor space at all. A 2021 survey by the neighborhood association found that residents ranked a place to grow food second only to a safer crosswalk on Mill Street among their wishes for the area.

The nearest full-service grocery store is a forty-minute walk or two bus transfers away. The association runs a monthly produce box that is collected at the library, but it reaches fewer than eighty households and is sold out within an hour of each announcement. The pilot garden grew out of the people who stood in that line.

Transportation to the site is simple. The Number 12 bus stops at the corner of Mill Street and Front Street, a two minute walk from the gate, and a covered rack holds twenty bicycles. There is no parking lot, and the city asks visitors not to park along the access road.

The soil on the lot was tested before any beds were built. Lead and arsenic were both below the state guideline, but the lumber yard left patches of compacted gravel and old sawdust, so the pilot uses raised beds filled with delivered soil and compost instead of planting in the ground. The gravel stays in place under landscape fabric, which also keeps weeds from growing up through the paths between the beds.

The garden is run by a nine-member board that is elected each January by plot holders and meets on the second Tuesday of the month at the Riverside library. Board seats are unpaid. The board approves the budget, sets the plot fee, settles disputes about plots and reports each fall to the neighborhood association and to the city office that holds the lease.`,
    },
  ],
};

const warehouse: FixtureNotebook = {
  key: "warehouse",
  title: "Harbor Warehouse Safety Training",
  sources: [
    {
      key: "forklift",
      title: "Forklift safety",
      text: `Forklift operators must complete 8 hours of classroom training and a practical evaluation every three years. Never exceed the rated capacity of 5,000 pounds. Sound the horn at every blind corner. Keep the forks 4 to 6 inches above the floor while traveling, and never carry a passenger.`,
    },
    {
      key: "ppe",
      title: "Protective equipment policy",
      text: `Hard hats, safety glasses and steel-toe boots are required on the warehouse floor. High-visibility vests are required whenever forklifts are operating. Ear protection is required where noise exceeds 85 decibels. Report damaged equipment to your supervisor before the start of the shift.`,
    },
    {
      key: "training-schedule",
      title: "Training schedule and budget",
      text: `New hire training runs Monday and Tuesday, 7:00 a.m. to 3:30 p.m. Refresher courses run on the first Wednesday of every month. The training budget is $12,000 per quarter, and water and snacks are provided at every session. Questions about the schedule go to the safety office.`,
    },
  ],
};

export const FIXTURES: FixtureNotebook[] = [garden, warehouse];
