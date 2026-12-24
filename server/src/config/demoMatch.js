// Fictional teams and players for the always-live demo match.
const player = (name, role) => ({ name, role });

export const DEMO_MATCH_ID = 'demo';

export const demoTeams = [
  {
    code: 'BLR',
    name: 'Bengaluru Blazers',
    shortName: 'BLZ',
    color: '#E4572E',
    players: [
      player('Arjun Rao', 'bat'),
      player('Kabir Sethi', 'bat'),
      player('Vikram Iyer', 'bat'),
      player('Rohan Desai', 'bat'),
      player('Siddharth Nair', 'wk'),
      player('Aditya Kulkarni', 'all'),
      player('Manav Joshi', 'all'),
      player('Harsh Patil', 'bowl'),
      player('Nikhil Bhat', 'bowl'),
      player('Yash Menon', 'bowl'),
      player('Tanmay Gowda', 'bowl'),
    ],
  },
  {
    code: 'DEL',
    name: 'Delhi Dynamos',
    shortName: 'DYN',
    color: '#3D7DD8',
    players: [
      player('Imran Qadir', 'bat'),
      player('Dev Malhotra', 'bat'),
      player('Karan Sood', 'bat'),
      player('Parth Arora', 'bat'),
      player('Aman Bedi', 'wk'),
      player('Rahul Chauhan', 'all'),
      player('Sameer Khanna', 'all'),
      player('Gautam Bhalla', 'bowl'),
      player('Zubin Ahuja', 'bowl'),
      player('Varun Saxena', 'bowl'),
      player('Lakshay Tyagi', 'bowl'),
    ],
  },
];

export function demoMatchDocument(oversPerInnings) {
  return {
    matchId: DEMO_MATCH_ID,
    title: 'Bengaluru Blazers vs Delhi Dynamos',
    format: `T${oversPerInnings}`,
    venue: 'Krikbuzz Oval, Bengaluru',
    oversPerInnings,
    teams: demoTeams,
    status: 'live',
  };
}
