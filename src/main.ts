import { isRoomSlug, mountPostOffice } from './post-office';

const root = document.getElementById('post-office-root')!;
const roomFromPath = location.pathname.match(/^\/r\/([^/]+)\/?$/)?.[1];
const roomFromQuery = new URLSearchParams(location.search).get('room');
const words = ['orbit-parcel', 'lunar-stamp', 'solar-airmail', 'astro-chute', 'nova-packet'];
const room = isRoomSlug(roomFromPath) ? roomFromPath : isRoomSlug(roomFromQuery) ? roomFromQuery :
  `${words[Math.floor(Math.random() * words.length)]}-${Math.floor(10 + Math.random() * 90)}`;
if (room !== roomFromPath) history.replaceState(null, '', `/r/${room}`);
mountPostOffice(root, { room, origin: location.origin });
