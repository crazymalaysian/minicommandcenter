const test = require('node:test');
const assert = require('node:assert');
const { cleanDescription, joinLink, upcoming } = require('../src/calendar');
const { merge } = require('../src/calendars');

test('Outlook Teams boilerplate is cut from the description', () => {
  const d = 'Agenda: Q1 numbers\nBring the deck\n\n________________________________________________________________________________\nMicrosoft Teams meeting\nJoin: https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=x\nMeeting ID: 123\nNeed help?<https://aka.ms/JoinTeamsMeeting>';
  assert.strictEqual(cleanDescription(d), 'Agenda: Q1 numbers\nBring the deck');
});

test('HTML descriptions (Google) become plain text', () => {
  assert.strictEqual(cleanDescription('Hi&nbsp;all<br>See <a href="https://x.com">doc</a> &amp; notes<br><br><br>Thanks'), 'Hi all\nSee doc & notes\n\nThanks');
});

test('long descriptions are capped', () => {
  assert.ok(cleanDescription('a'.repeat(5000)).length <= 1201);
});

test('join links: Teams, Meet and Zoom only', () => {
  assert.strictEqual(joinLink('Join: https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc/0?context=%7b%7d\nMeeting ID'),
    'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc/0?context=%7b%7d');
  assert.strictEqual(joinLink('<https://teams.microsoft.com/l/meetup-join/abc>'), 'https://teams.microsoft.com/l/meetup-join/abc');
  assert.strictEqual(joinLink('call at https://meet.google.com/abc-defg-hij today'), 'https://meet.google.com/abc-defg-hij');
  assert.strictEqual(joinLink('https://company.zoom.us/j/123456789?pwd=x'), 'https://company.zoom.us/j/123456789?pwd=x');
  assert.strictEqual(joinLink('https://evil.example.com/teams.microsoft.com/l/meetup-join/x'), '');
  assert.strictEqual(joinLink(''), '');
});

const ics = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:g1
SUMMARY:Design review
LOCATION:Room 4
DESCRIPTION:Walk through the mockups<br>Meet: https://meet.google.com/abc-defg-hij
ORGANIZER;CN=Alex Doe:mailto:alex@example.com
ATTENDEE;CN=A:mailto:a@example.com
ATTENDEE;CN=B:mailto:b@example.com
DTSTART:20261204T080000Z
DTEND:20261204T090000Z
END:VEVENT
END:VCALENDAR`;

test('events carry details, a join link and a stable id', () => {
  const [e] = upcoming(ics, Date.UTC(2026, 11, 4, 0, 0), 3);
  assert.strictEqual(e.description, 'Walk through the mockups\nMeet: https://meet.google.com/abc-defg-hij');
  assert.strictEqual(e.organizer, 'Alex Doe');
  assert.strictEqual(e.attendees, 2);
  assert.strictEqual(e.join, 'https://meet.google.com/abc-defg-hij');
  const a = merge([{ cal: { name: 'Google', color: '#4fd1a5' }, events: [e] }])[0];
  const b = merge([{ cal: { name: 'Google', color: '#4fd1a5' }, events: [e] }])[0];
  assert.match(a.id, /^[0-9a-f]{12}$/);
  assert.strictEqual(a.id, b.id);
});
