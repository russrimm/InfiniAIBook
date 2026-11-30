/**
 * Fictional, harmless content for the documentation screenshots. Nothing here
 * describes a real place, person or organization. The numbers match the
 * infographic style gallery (src/lib/infographicSamples.ts) so every picture in
 * the docs tells the same story.
 */

export type SeedSource = { title: string; text: string; summary: string; tags: string[] };
export type SeedNote = { title: string; content: string };

/** A fixed moment all seeded timestamps count from, so pictures do not change from run to run. */
export const BASE_TIME = Date.UTC(2026, 10, 18, 15, 0, 0);

export const GARDEN_TITLE = "Community garden | Sample notebook";
export const GARDEN_EMOJI = "🌱";

export const GARDEN_SOURCES: SeedSource[] = [
  {
    title: "Riverside Garden — project brief",
    tags: ["Planning"],
    summary: "A pilot to turn a vacant lot on Elm Street into 24 shared raised beds in one growing season.",
    text: `Riverside Garden is a fictional demonstration project, written as sample content for the InfiniAIBook documentation.

Goal. The neighborhood association proposes to turn the vacant lot on Elm Street into a shared community garden with 24 raised beds in a single growing season. The pilot is funded by a $5,000 city micro-grant and run by volunteers.

Why this lot. The lot has sat empty for six years. It gets full sun, it is a short walk from three apartment buildings and it has a level path from the sidewalk, so people with strollers or wheelchairs can reach it.

Timeline. April is for build day and bed assignment. May is for planting. June through August is routine care: watering, weeding and a monthly check-in. September is the harvest review, when the association decides whether to continue, expand or close the pilot.

Success measures. All 24 beds are planted by the end of May. No bed goes more than two days without water. At least 12 volunteers commit to weekly shifts. The association keeps a shared observation log of soil moisture, pests, growth and harvests, so the September review can compare yield and water use against the plan.

Governance. A steering group of five residents decides on bed assignments and the rota. Decisions are posted on the notice board at the lot and in the neighborhood newsletter.`,
  },
  {
    title: "Planting & water plan",
    tags: ["Planning"],
    summary: "Water is the biggest cost and risk: a hydrant permit, two 500-gallon tanks and a drip kit that cuts use by about 40%.",
    text: `Water. The lot has no tap, so water supply is the biggest cost and the biggest risk. The plan calls for a city hydrant permit and two 500-gallon tanks, refilled weekly from the hydrant by the water lead.

Drip irrigation. A drip kit costs $640 up front and uses about 40% less water than watering by hand. It pays off once all 24 beds are planted, because hand watering 24 beds takes several volunteers every day in July and August. The kit is paid from the grant.

Beds. Each of the 24 raised beds is 4 by 8 feet. Six beds are lower, with a waist-high edge, for people who need to reach from a wheelchair or a stool. Beds are filled with a mix of compost and topsoil delivered in April.

Crops. Spring: lettuce, radishes, peas and spinach. Summer: tomatoes, peppers, beans, squash and herbs. Fall: kale, carrots and garlic. Every bed gets a sign with its crop and its caretaker's first name.

Watering rule. No bed goes more than two days without water. In a heat wave, beds are checked daily and the tanks are topped up twice a week.`,
  },
  {
    title: "Volunteer workshop notes",
    tags: ["Community"],
    summary: "Two Saturday workshops signed up 38 volunteers, 12 of them for weekly shifts; a clear rota and buddies matter most.",
    text: `Two Saturday workshops were held in March at the community room. This is a fictional summary written for the documentation.

Turnout. 38 volunteers signed up across the two workshops. 12 committed to weekly watering shifts, which is exactly the number the plan needs to keep every bed watered.

What people asked for. A clear signup process, a rota everyone can see, and a way to stay informed without attending every meeting. Newcomers said not knowing the routine was the main thing holding them back.

Agreed approach. Watering buddies: each shift has two people, one experienced and one new. A weekly watering lead who sends a reminder every Thursday. A backup lead for when the lead is away. A shared rota calendar. A monthly check-in meeting of 30 minutes, with tea.

Open questions. Who holds the tool shed key? What happens when it rains for a week and nothing needs watering? How do we thank the people who show up every week?`,
  },
  {
    title: "Resident survey",
    tags: ["Community"],
    summary: "210 residents answered: 68% would use a plot, fresh produce ranked first, and 12% asked for accessible beds.",
    text: `The neighborhood association surveyed residents in February. This is fictional data written for the documentation.

Response. 210 residents answered, about one household in four.

Interest. 68% said they would use a plot. Of those, most would share a bed with a neighbor rather than take one alone.

Why. Fresh produce ranked first, followed by meeting neighbors, then a place to be outdoors. 31% of respondents live in apartments with no outdoor space of their own, which matches the group the pilot aims to serve first.

Access. 12% asked for beds they can reach from a wheelchair or a stool.

Concerns. The top concern was that the garden would be neglected in August. The second was who is responsible when something goes wrong. A few people asked whether children can take part, and the answer was yes, with an adult.`,
  },
  {
    title: "Budget and grant notes",
    tags: ["Planning"],
    summary: "How the $5,000 micro-grant is split between lumber and soil, water, tools and permits.",
    text: `The city micro-grant is $5,000 and cannot be carried over to next year. This is a fictional budget written for the documentation.

Raised-bed lumber and soil: $2,600.
Drip irrigation kit: $640.
Two 500-gallon water tanks: $700.
Tools, signs and the tool shed lock: $460.
Hydrant permit and liability insurance: $600.

Total: $5,000. Anything that goes over comes from the neighborhood association's own fund, which has $400 set aside. The treasurer posts a one-page summary after build day and again at the September review.`,
  },
  {
    title: "Site survey: Elm Street lot",
    tags: ["Planning"],
    summary: "The lot is flat, in full sun, and 90 meters from a hydrant, with a soil test that passed.",
    text: `The Elm Street lot measures about 2,800 square feet, with a fence on two sides. This is a fictional site survey written for the documentation.

Sun and shade. Full sun from late morning until evening. A single tree on the east edge shades the first bed in the morning.

Soil. A soil test showed nothing above the city's limits, but beds are raised and filled with imported soil anyway, so the existing ground is never in contact with food.

Water. The nearest hydrant is about 90 meters from the gate. A hose that long needs a pressure check and a permit.

Access. A level gravel path from the sidewalk to the gate, and a 36-inch gate. The six low beds sit closest to the gate.

Security. A lockable tool shed on the north fence. No lights on site, so work is limited to daylight hours.`,
  },
];

export const GARDEN_NOTES: SeedNote[] = [
  {
    title: "Questions for the steering group",
    content: `- Who holds the tool shed key?
- What happens when it rains for a week and nothing needs watering?
- Should the six low beds be reserved for people who need them, or open to everyone?
- Do we publish the observation log, or keep it for the September review?`,
  },
];

/** The questions asked of the real model once, to record its answers. */
export const CHAT_QUESTIONS = [
  "What should we prioritize for the community garden pilot?",
  "Who covers the weekly watering rota, and what happens if the lead is away?",
] as const;

/** The question asked across all notebooks on the Search page. */
export const ASK_QUESTION = "Who leads and covers the weekly watering rota?";

/** Small notebooks for the home page list. */
export const OTHER_NOTEBOOKS: { title: string; emoji: string; sources: { title: string; text: string }[] }[] = [
  {
    title: "Rooftop beekeeping notes",
    emoji: "🐝",
    sources: [
      {
        title: "Hive inspection log",
        text: "A fictional log for the documentation. The two rooftop hives are inspected every nine days from April to October. Queens were marked in May. The strongest colony produced about 18 pounds of honey. Foragers favor the linden trees on the next block and the herb beds on the roof.",
      },
    ],
  },
  {
    title: "Neighborhood composting guide",
    emoji: "♻️",
    sources: [
      {
        title: "Compost basics",
        text: "A fictional guide for the documentation. Mix one part green material, like vegetable scraps, with two parts brown material, like dry leaves. Turn the pile every two weeks. A finished pile smells like forest soil and takes three to six months.",
      },
    ],
  },
  {
    title: "Library renovation survey",
    emoji: "📚",
    sources: [
      {
        title: "Survey results",
        text: "A fictional survey for the documentation. 412 patrons answered. The top request was quiet study rooms, followed by longer evening hours and more power outlets. Only 9% asked for more computers.",
      },
    ],
  },
  {
    title: "Trail volunteer handbook",
    emoji: "🥾",
    sources: [
      {
        title: "Trail maintenance basics",
        text: "A fictional handbook for the documentation. Volunteers work in crews of four. Clear drainage ditches first, then cut back brush to four feet either side of the path. Always carry water, a first-aid kit and a whistle.",
      },
    ],
  },
  {
    title: "Block party planning",
    emoji: "🎉",
    sources: [
      {
        title: "Checklist",
        text: "A fictional checklist for the documentation. Apply for the street closure three weeks ahead. Ask each household to bring one dish and one chair. Set up the first tables at noon and the music at two.",
      },
    ],
  },
  {
    title: "Allotment association handbook",
    emoji: "🥕",
    sources: [
      {
        title: "Plot rules and water rota",
        text: "A fictional handbook for the documentation. The site secretary leads the weekly water rota and sends the schedule every Friday. When a plot holder is away, the neighbor listed beside them on the rota covers the watering. A plot with no water for three days is reported to the committee.",
      },
    ],
  },
  {
    title: "Seed library catalog",
    emoji: "🌻",
    sources: [
      {
        title: "Catalog",
        text: "A fictional catalog for the documentation. The seed library lends 60 varieties of vegetables, herbs and flowers. Borrow up to five packets a season and return seeds from your best plant in the fall.",
      },
    ],
  },
];
