/* The agents that work in the HQ office. Shared by the app (names, rooms) and the server (what each one looks after). */
export const AGENTS = [
  { id: 'manager', name: 'Manager agent',  short: 'MG', room: 'Manager',  color: '#35e15d', areas: null,
    blurb: 'The whole week: priorities, schedule, and which agent handles what.' },
  { id: 'sales',   name: 'Leads agent',    short: 'LD', room: 'Leads',    color: '#f5b83d', areas: ['leads'],
    blurb: 'Your pipeline: who to follow up, what to say, and how to close.' },
  { id: 'ads',     name: 'Ads agent',      short: 'AD', room: 'Ads',      color: '#5aa9ff', areas: ['ads'],
    blurb: "Client ad results: what's working, what's wasting money, what to fix." },
  { id: 'clients', name: 'Clients agent',  short: 'CL', room: 'Clients',  color: '#3fd9c4', areas: ['clients'],
    blurb: 'Client work, renewals, and who could buy more from you.' },
  { id: 'web',     name: 'Web & SEO agent', short: 'WB', room: 'Web & SEO', color: '#b48cff', areas: ['web'],
    blurb: 'Website builds, fixes and the SEO jobs that move rankings.' },
  { id: 'content', name: 'Content agent',  short: 'CT', room: 'Content',  color: '#ff7ab8', areas: ['content'],
    blurb: 'Posts and videos for ALM Lab and for your clients.' },
  { id: 'money',   name: 'Money agent',    short: 'MN', room: 'Money',    color: '#e8e36a', areas: ['money'],
    blurb: 'Revenue, retainers, spending and your monthly goal.' },
  { id: 'growth',  name: 'Growth agent',   short: 'GR', room: 'Growth',   color: '#ff8a4c', areas: ['growth'],
    blurb: 'More leads and more profit: ideas, tests and pricing.' },
];
export const AGENT_IDS = AGENTS.map(a => a.id);
export const agentById = id => AGENTS.find(a => a.id === id);
