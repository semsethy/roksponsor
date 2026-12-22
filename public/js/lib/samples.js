/* js/lib/samples.js: sample files for the demo, so the AI flows can run without your own proposal or policy.
   They're plain text with "---" between pages; the reader treats each part as a page. */

const PROPOSAL = [
`Mekong Youth Hack 2027
Sponsorship proposal from Mekong Youth Network
Phnom Penh, February 2027`,
`About the event
Event: Mekong Youth Hack 2027
Dates: 13–14 February 2027
Venue: Raintree Hall, Toul Kork, Phnom Penh
A 48-hour hackathon where 600 university students build apps for transport and digital payments. The hall closes at midnight on day one, so many students need a ride home.`,
`Who comes
We expect 600 students from 14 universities. Last year 380 students came.
Most guests are university students studying IT, business and design.`,
`What we need from sponsors
- Rides home for students after midnight
- Cash for late-night shuttle buses`,
`More needs
- Mobile data for the teams
- Coffee and snacks overnight`,
`What sponsors get
- Pick-up zone at the main entrance
- Announcement posts on our Facebook and Telegram pages
- Logo on the backdrop
- Booth in the hall
- Thank-you on stage`,
`Schedule
Saturday 9:00 opening, team forming and mentoring.
Saturday 23:30 hall closes for the night.
Sunday 9:00 coding resumes. Sunday 17:00 final pitches and awards.`,
`Judges and mentors
Twelve mentors from local startups and banks support the teams.`,
`Budget
Venue $1,800 · food $2,400 · prizes $3,000 · transport $1,200.`,
`Last year
Mekong Youth Hack 2026 had 380 students and 64 teams. Monument Books gave books as prizes.`,
`Media
Our pages reach 18,000 followers. Two local TV channels covered the 2026 final.`,
`Contact
Sokha Chan, Partnerships lead · Telegram @sokha_myn · sokha@mekongyouth.example`,
].join("\n---\n");

const POLICY = [
`Sponsorship policy 2027
How we support community events in Cambodia`,
`What we give
- Promo codes: 20% off drinks, up to $2 per code, up to 500 codes per event
- Products: bottled cold brew for guests, about $1.50 each, up to 300 per event
- Cash: up to $1,500 per event`,
`What we want back
- Our logo on the main backdrop (most important)
- An announcement post on the organizer's pages (most important)
- A sampling booth near the entrance
- A thank-you on stage`,
`Who we support
- Events in Phnom Penh or Siem Reap only
- At least 300 guests
- We need 21 days' notice before the event
- Is the event alcohol-free?
- Total support of no more than $2,000 per event`,
`What we look for
We want young people aged 18 to 30 to try our drinks at events where they stay for several hours.`,
].join("\n---\n");

export const sampleProposalFile = () => new File([PROPOSAL], "Mekong-Youth-Hack-2027 (sample).txt", { type: "text/plain" });
export const samplePolicyFile = () => new File([POLICY], "Sponsorship-Policy-2027 (sample).txt", { type: "text/plain" });
