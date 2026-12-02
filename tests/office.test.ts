import { describe, expect, it, vi } from 'vitest';
import { OfficeRegistry, Room } from '../server/office';

function shift(lifetimeMs?: number) {
  let now = 0;
  const room = new Room('orbit-parcel-42', () => now, lifetimeMs);
  const advance = (ms: number) => {
    now += ms;
    return room.snapshot();
  };
  const station = (id: string) => room.snapshot().stations.find(candidate => candidate.id === id)!;
  return { room, advance, station };
}

describe('clerk presence and arrivals', () => {
  it('gives each docking pad a distinct customer and pairs Cooper with the dog', () => {
    const { room } = shift();
    const customers = Array.from({ length: 4 }, () => room.arrive());
    expect(customers.map(({ name, accessory }) => [name, accessory])).toEqual([
      ['Mint', 'alien'], ['Relay', 'robot'], ['Cooper', 'dog'], ['Nova', 'explorer'],
    ]);
    expect(customers.map(({ item, itemName }) => [item, itemName])).toEqual([
      ['postcard', 'Star Postcard'], ['airmail', 'Orbit Letter'], ['parcel', 'Cargo Cube'], ['webhook_gram', 'Webhook Zap-Gram'],
    ]);
    expect(room.process('brown parcel').item).toBe('parcel');
  });

  it('opens for clerk activity, brings customers to the counter, and closes when the clerk lease ends', () => {
    const { room, advance } = shift();
    expect(advance(10_000)).toMatchObject({ open: false, customers: [] });
    expect(room.happening('knock').state.customers).toHaveLength(0);
    expect(room.look()).toMatchObject({ open: true, clerks: 1, streams: 0 });
    expect(advance(4_999).customers).toHaveLength(0);
    expect(advance(1).customers).toMatchObject([{ id: 'c1', item: 'postcard', arrivedAt: 15_000 }]);
    expect(room.happening('knock').state.customers).toHaveLength(2);
    expect(advance(85_000)).toMatchObject({ open: false, night: null, clerks: 0, customers: [] });
    expect(room.snapshot().activity).toContainEqual(expect.objectContaining({ text: expect.stringContaining('CLOSED'), time: 100_000 }));
    expect(room.deliveryHistory('street.happening')).toEqual([]);
  });

  it('counts streams and distinct clerks and keeps the idle lease after the final disconnect', () => {
    const { room, advance } = shift();
    const customer = room.streamOpened('postoffice.customer', 'stanley');
    const timer = room.streamOpened('sorting.timer', 'stanley');
    const street = room.streamOpened('street.happening', 'beatrice');
    const relief = room.addClerk('relief');

    expect(advance(31_000)).toMatchObject({ open: true, clerks: 3, streams: 3 });
    expect(room.streamCount('postoffice.customer')).toBe(1);
    expect(room.look()).toMatchObject({ clerks: 3 });
    room.streamClosed(customer);
    room.streamClosed(timer);
    room.removeClerk(relief);
    expect(room.snapshot()).toMatchObject({ open: true, clerks: 1, streams: 1 });
    room.streamClosed(street);
    expect(room.snapshot()).toMatchObject({ open: true, clerks: 1, streams: 0 });
    expect(advance(90_000)).toMatchObject({ open: false, night: null, clerks: 0, streams: 0 });
  });

  it('expires a room even if a clerk is still present', () => {
    const { room, advance } = shift(10_000);
    room.addClerk();
    expect(advance(9_999)).toMatchObject({ open: true, remainingMs: 1 });
    expect(advance(1)).toMatchObject({ open: false, night: 'late', remainingMs: 0 });
    expect(room.deliveryHistory('street.happening')).toMatchObject([
      { time: 10_000, data: { kind: 'closing', detail: 'The postal shift is over. The counter is closed.' } },
    ]);
  });

  it('closes an unwatched shift once and reopens it when its page returns', () => {
    const { room, advance } = shift();
    room.streamOpened();
    expect(advance(1_800_000)).toMatchObject({
      open: false, night: 'unwatched', streams: 1, customers: [],
    });
    expect(room.snapshot().stations.every(station => station.status === 'idle')).toBe(true);
    expect(room.look()).toMatchObject({ open: false, night: 'unwatched' });
    expect(room.deliveryHistory('street.happening').filter(event => event.data.kind === 'closing')).toMatchObject([
      { time: 1_800_000, data: { detail: 'The counter closed after going unwatched.' } },
    ]);
    expect(room.watch()).toMatchObject({ open: true, night: null, customers: [] });
    expect(advance(5_000).customers).toHaveLength(1);
  });

  it('closes a continuously watched shift at two hours and resets the night lock', () => {
    const { room, advance } = shift();
    room.streamOpened();
    for (let i = 0; i < 7; i++) {
      expect(advance(900_000).open).toBe(true);
      room.watch();
    }
    expect(advance(900_000)).toMatchObject({ open: false, night: 'late', streams: 1 });
    expect(room.watch()).toMatchObject({ open: false, night: 'late' });
    expect(() => room.process('postcard')).toThrow('closed for the night');
    expect(room.reset()).toMatchObject({ open: true, night: null, streams: 1 });
  });

  it('bounds the counter to four spots and keeps patience ticking during frequent reads', () => {
    const { room, advance } = shift();
    const first = room.arrive('airmail');
    room.arrive('parcel');
    room.arrive('express_tube');
    room.arrive('postcard');
    expect(() => room.arrive()).toThrow('All four counter spots');
    expect(room.eventsSince().events[0]).toMatchObject({
      name: 'postoffice.customer', data: { kind: 'arrived', customer: first },
    });

    for (let i = 0; i < 440; i++) advance(250);
    expect(room.snapshot().customers[0]).toMatchObject({ patienceSeconds: 40, mood: 'grumbling' });
    expect(advance(40_000)).toMatchObject({ customers: [], score: { leftWaiting: 4 } });
    expect(room.eventsSince().events.filter(event => event.data.customer_id === first.id)).toMatchObject([
      { time: 0, data: { kind: 'arrived', customer_id: first.id, name: first.name, item: first.item, patience_s: 150 } },
      { time: 110_000, data: { kind: 'grumbling', customer_id: first.id, name: first.name, item: first.item, patience_s: 40 } },
      { time: 150_000, data: { kind: 'left', customer_id: first.id, name: first.name, item: first.item } },
    ]);
    expect(room.arrive().id).toBe('c5');
  });
});

describe('mail and stations', () => {
  const catalog = [
    { id: 'postcard', kind: 'scale', processSeconds: 8, jamSeconds: null },
    { id: 'airmail', kind: 'press', processSeconds: 15, jamSeconds: 30 },
    { id: 'parcel', kind: 'press', processSeconds: 18, jamSeconds: 30 },
    { id: 'webhook_gram', kind: 'press', processSeconds: 20, jamSeconds: 30 },
    { id: 'collection_crate', kind: 'press', processSeconds: 30, jamSeconds: 30 },
    { id: 'express_tube', kind: 'chute', processSeconds: 25, jamSeconds: 30 },
  ];

  it.each(catalog)('processes $id on the $kind with the advertised timers', ({ id, kind, processSeconds, jamSeconds }) => {
    const { room, advance, station } = shift();
    const customer = room.arrive(id);
    const started = room.process(id);
    expect(started).toMatchObject({ kind, status: 'processing', customerId: customer.id, remainingSeconds: processSeconds });
    expect(room.snapshot().menu).toContainEqual(expect.objectContaining({ id, process_s: processSeconds, jam_s: jamSeconds }));

    advance(processSeconds * 1000 - 1);
    expect(station(started.id)).toMatchObject({ status: 'processing', remainingSeconds: 1 });
    advance(1);
    expect(station(started.id)).toMatchObject({ status: 'ready', readyAt: processSeconds * 1000, jamRemainingSeconds: jamSeconds });
    expect(room.eventsSince().events).toContainEqual(expect.objectContaining({
      name: 'sorting.timer', time: processSeconds * 1000,
      data: { kind: 'ready', station: started.id, item: id, customer_id: customer.id },
    }));

    if (jamSeconds === null) {
      room.addClerk();
      advance(120_000);
      expect(station(started.id)).toMatchObject({ status: 'ready', jamRemainingSeconds: null });
      return;
    }

    advance(jamSeconds * 1000 - 1);
    expect(station(started.id)).toMatchObject({ status: 'ready', jamRemainingSeconds: 1 });
    advance(1);
    expect(station(started.id)).toMatchObject({ status: 'jammed', jamRemainingSeconds: 0 });
    expect(room.eventsSince().events).toContainEqual(expect.objectContaining({
      name: 'sorting.timer', time: (processSeconds + jamSeconds) * 1000,
      data: { kind: 'jammed', station: started.id, item: id, customer_id: customer.id },
    }));
    expect(() => room.dispatch(customer.id)).toThrow('No ready');
    expect(room.clear(started.id)).toMatchObject({ deadLettered: 1, item: id });
  });

  it('allocates both presses and calculates tips from each matching customer’s remaining patience', () => {
    const { room, advance, station } = shift();
    expect(room.snapshot().stations.map(({ id }) => id)).toEqual(['scale', 'press-1', 'press-2', 'chute']);
    const first = room.arrive('airmail');
    const second = room.arrive('parcel');
    const third = room.arrive('postcard');
    expect(room.process('airmail').id).toBe('press-1');
    expect(room.process('parcel').id).toBe('press-2');
    room.process('postcard');
    expect(() => room.process('webhook_gram')).toThrow('No free press');
    expect(() => room.dispatch(first.id)).toThrow('No ready');

    advance(15_000);
    expect(room.dispatch(first.id)).toMatchObject({ station: 'press-1', tip: 5 });
    advance(16_000);
    expect(room.dispatch(second.id)).toMatchObject({ station: 'press-2', tip: 4 });
    advance(35_000);
    expect(room.dispatch(third.id)).toMatchObject({ station: 'scale', tip: 3, score: { dispatched: 3, coins: 12 } });
    expect(station('scale')).toMatchObject({ status: 'idle', item: null, customerId: null });
    expect(room.eventsSince().events.filter(event => event.data.kind === 'dispatched')).toHaveLength(3);
  });

  it('releases a ready item from a departing customer so a matching order can be served', () => {
    const { room, advance, station } = shift();
    const release = room.addClerk();
    const departing = room.arrive('postcard');
    room.process('postcard');
    const waiting = room.arrive('postcard');
    room.say('Your order is on its way.', waiting.id);
    advance(130_000);
    expect(() => room.dispatch(waiting.id)).toThrow('No ready');
    advance(20_000);
    expect(station('scale')).toMatchObject({ status: 'ready', customerId: null });
    expect(() => room.dispatch(departing.id)).toThrow('is not waiting');
    expect(room.dispatch(waiting.id)).toMatchObject({ item: 'postcard', score: { leftWaiting: 1 } });
    room.removeClerk(release);
  });

  it('counts discarded mail and announces paper moths when the third item enters the pile', () => {
    const { room } = shift();
    for (const [index, item] of ['postcard', 'airmail', 'express_tube'].entries()) {
      const { id } = room.process(item);
      expect(room.clear(id)).toEqual({ station: id, item, deadLettered: index + 1, moths: index === 2 });
    }
    expect(room.snapshot()).toMatchObject({ pile: 3, moths: true });
    expect(room.eventsSince().events).toContainEqual(expect.objectContaining({
      name: 'street.happening', data: { kind: 'moths', detail: expect.stringContaining('Space moths') },
    }));
    expect(() => room.clear('scale')).toThrow('already clear');
  });
});

describe('counter conversation and street happenings', () => {
  it('adds patience on reassurance and records conversation for other clerks', () => {
    const { room, advance } = shift();
    const customer = room.arrive('postcard');
    expect(advance(110_500).customers[0].mood).toBe('grumbling');
    expect(room.say('  Your postcard is on its way.  ', customer.id)).toMatchObject({
      text: 'Your postcard is on its way.', customerId: customer.id, time: 110_500, soothed: true,
    });
    expect(room.look().customers[0]).toMatchObject({ mood: 'happy', patienceSeconds: 55 });
    expect(room.say('The scale is free.').soothed).toBe(false);
    expect(room.say('Hang in there.', customer.id).soothed).toBe(false);
    expect(room.look().heard.map(line => line.text)).toEqual(['Hang in there.', 'The scale is free.', 'Your postcard is on its way.']);
    expect(advance(54_499).customers.some(waiting => waiting.id === customer.id)).toBe(true);
    expect(advance(1).customers.some(waiting => waiting.id === customer.id)).toBe(false);
    expect(() => room.say('   ')).toThrow('Say something');
  });

  it('lets a goose steal ready mail and emits a different text when all stations are empty', () => {
    const { room, advance, station } = shift();
    const customer = room.arrive('postcard');
    room.process('postcard');
    expect(advance(8_000).open).toBe(true);
    expect(room.happening('goose')).toMatchObject({ detail: expect.stringContaining('stole the postcard') });
    expect(station('scale').status).toBe('idle');
    expect(room.snapshot().customers).toContainEqual(expect.objectContaining({ id: customer.id }));
    expect(room.eventsSince().events.at(-1)).toMatchObject({
      name: 'street.happening', data: { kind: 'goose', station: 'scale', item: 'postcard', customer_id: customer.id },
    });
    expect(room.happening('goose')).toMatchObject({ detail: expect.stringContaining('waddled across') });
    expect(room.deliveryHistory('street.happening').map(event => event.data.kind)).toEqual(['goose', 'goose']);
  });

  it('runs the mail van up to capacity and toggles rain', () => {
    const { room } = shift();
    expect(room.happening('rush').state.customers).toHaveLength(0);
    room.look();
    expect(room.happening('rush').state.customers).toHaveLength(3);
    expect(room.happening('rush').state.customers).toHaveLength(4);
    expect(room.happening('rush').state.customers).toHaveLength(4);
    expect(room.happening('rain').state).toMatchObject({ rain: true });
    expect(room.snapshot().customers.every(customer => customer.patienceSeconds === 180)).toBe(true);
    expect(room.happening('rain').state.rain).toBe(false);
  });

  it('adds five seconds per flicker and restores the lights after overlapping flickers', () => {
    const { room, advance, station } = shift();
    room.process('postcard');
    advance(2_000);
    expect(room.happening('flicker').state.flicker).toBe(true);
    advance(1_000);
    expect(station('scale').remainingSeconds).toBe(9);
    room.happening('flicker');
    expect(advance(2_799).flicker).toBe(true);
    expect(advance(1).flicker).toBe(false);
    expect(station('scale')).toMatchObject({ status: 'processing', startedAt: 0, remainingSeconds: 13 });
    advance(12_200);
    expect(station('scale')).toMatchObject({ status: 'ready', readyAt: 18_000 });
  });

  it('runs spontaneous street happenings and clears rain after 25 seconds', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const { room, advance } = shift();
      room.addClerk();
      expect(room.happening('rain').state.rain).toBe(true);
      expect(advance(25_000).rain).toBe(false);
      expect(advance(154_999).events.filter(event => event.data.kind === 'goose')).toHaveLength(0);
      expect(advance(1).events).toContainEqual(expect.objectContaining({
        time: 180_000, data: { kind: 'goose', detail: expect.any(String) },
      }));
    } finally {
      random.mockRestore();
    }
  });
});

describe('on-demand event triggers', () => {
  it('uses the normal customer transitions and updates patience and the score', () => {
    const { room } = shift();
    const event = 'postoffice.customer';
    expect(room.trigger({ event, kind: 'left' })).toBe('Seat a customer first.');
    room.trigger({ event, kind: 'arrived' });
    const [customer] = room.snapshot().customers;
    room.trigger({ event, kind: 'grumbling' });
    expect(room.snapshot().customers[0]).toMatchObject({ id: customer.id, mood: 'grumbling', patienceSeconds: 40 });
    expect(room.trigger({ event, kind: 'grumbling' })).toBe('All waiting customers are already grumbling.');
    room.trigger({ event, kind: 'left' });
    expect(room.snapshot()).toMatchObject({ customers: [], score: { leftWaiting: 1 } });
    expect(room.deliveryHistory(event).map(({ data }) => [data.kind, data.customer_id]))
      .toEqual(['arrived', 'grumbling', 'left'].map(kind => [kind, customer.id]));
  });

  it('finishes and jams the selected station and starts demo work on an idle counter', () => {
    const { room, station, advance } = shift();
    const event = 'sorting.timer';
    expect(room.trigger({ event, kind: 'ready', station: 'scale' })).toBe('The station timer has already moved on.');
    room.process('express_tube');
    room.trigger({ event, kind: 'ready', station: 'chute' });
    expect(station('chute')).toMatchObject({ status: 'ready', jamRemainingSeconds: 30 });
    room.trigger({ event, kind: 'jammed', station: 'chute' });
    expect(station('chute')).toMatchObject({ status: 'jammed', remainingSeconds: 0 });
    room.trigger({ event, kind: 'jammed' });
    expect(station('press-1').status).toBe('jammed');
    room.trigger({ event, kind: 'ready' });
    expect(station('press-2').status).toBe('ready');
    expect(room.deliveryHistory(event).map(({ data }) => [data.station, data.kind])).toEqual([
      ['chute', 'ready'], ['chute', 'jammed'], ['press-1', 'jammed'], ['press-2', 'ready'],
    ]);
    advance(29_999);
    expect(station('press-2').status).toBe('ready');
    advance(1);
    expect(station('press-2').status).toBe('jammed');
  });

  it('makes demo rain and moths visible and resets them with the shift', () => {
    const { room } = shift();
    const event = 'street.happening';
    room.trigger({ event, kind: 'rain' });
    room.trigger({ event, kind: 'rain' });
    room.trigger({ event, kind: 'moths' });
    expect(room.snapshot()).toMatchObject({ rain: true, moths: true, pile: 0, score: { deadLettered: 0 } });
    expect(room.deliveryHistory(event).map(({ data }) => data.kind)).toEqual(['rain', 'rain', 'moths']);
    expect(room.reset()).toMatchObject({ rain: false, moths: false });
  });
});

describe('room history', () => {
  it('replays events in deadline order and provides an isolated subscription payload', () => {
    const { room, advance } = shift();
    const seen: number[] = [];
    const unsubscribe = room.subscribe(event => {
      seen.push(event.cursor);
      event.data.kind = 'mutated by subscriber';
    });
    room.arrive('collection_crate');
    room.process('collection_crate');
    room.process('airmail');
    room.addClerk();
    advance(150_000);
    unsubscribe();
    room.happening('rain');

    const history = room.eventsSince();
    expect(seen).toEqual(history.events.slice(0, -1).map(event => event.cursor));
    expect(history.events.map(event => event.time)).toEqual(history.events.map(event => event.time).sort((a, b) => a - b));
    expect(history.events.map(event => event.data.kind)).toContain('grumbling');
    expect(history.events.map(event => event.data.kind)).not.toContain('mutated by subscriber');
    expect(room.eventsSince(history.cursor - 1)).toEqual({ events: [history.events.at(-1)], cursor: history.cursor });
    expect(room.eventsSince(history.cursor).events).toEqual([]);
    const activityTimes = room.snapshot().activity.map(entry => entry.time);
    expect(activityTimes).toEqual([...activityTimes].sort((a, b) => b - a));
  });

  it('records wire traffic and delivery totals independently by event name', () => {
    const { room, advance } = shift();
    const payload = { events: ['arrived'] };
    const first = room.wire({ direction: 'out', method: 'notifications/events/event', summary: 'customer arrived', payload });
    payload.events.push('mutable');
    advance(500);
    const second = room.addWire({ direction: 'in', method: 'events/poll', summary: 'empty', quiet: true });
    expect(room.wireSince()).toMatchObject({
      cursor: 2, entries: [{ time: 0, payload: { events: ['arrived'] } }, { quiet: true, time: 500 }],
    });
    expect(room.wireSince(first.cursor)).toEqual({ cursor: second.cursor, entries: [second] });
    expect(room.snapshot().wireLog.map(entry => entry.cursor)).toEqual([2, 1]);

    room.arrive();
    room.recordDelivery('postoffice.customer', 'pushed', 1);
    room.recordDelivery('postoffice.customer', 'polled', 2);
    expect(room.deliveryStats('postoffice.customer')).toEqual({ pushed: 1, polled: 2, cursor: `${room.instance}:1` });
    expect(room.deliveryStats('sorting.timer')).toEqual({ pushed: 0, polled: 0, cursor: `${room.instance}:0` });
  });

  it('resets the shift while keeping connected clerks and event cursors live', () => {
    const { room, advance } = shift(60_000);
    const stream = room.streamOpened();
    const customer = room.arrive('postcard');
    room.process(customer.item);
    advance(8_000);
    room.dispatch(customer.id);
    room.process('airmail');
    room.clear('press-1');
    room.say('Time for a break.');
    room.happening('rain');
    room.happening('flicker');
    const previousCursor = room.cursor;
    const reset = room.reset();
    expect(reset).toMatchObject({
      open: true, streams: 1, remainingMs: 60_000, customers: [], heard: [], rain: false, flicker: false,
      score: { dispatched: 0, coins: 0, leftWaiting: 0, deadLettered: 0 }, pile: 0, moths: false,
    });
    expect(reset.stations.every(station => station.status === 'idle')).toBe(true);
    expect(room.eventsSince(previousCursor).events).toMatchObject([{ data: { kind: 'fresh_shift' } }]);
    expect(room.arrive().id).not.toBe(customer.id);
    room.streamClosed(stream);
    expect(room.open).toBe(true);
  });

  it('gives generated rooms distinct slugs and resolves named rooms consistently', () => {
    const registry = new OfficeRegistry(() => 0, () => 0);
    const first = registry.create();
    const second = registry.create();
    expect(first.slug).toBe('orbit-parcel-10');
    expect(second.slug).not.toBe(first.slug);
    expect(registry.defaultRoom()).toBe(first);
    expect(registry.get(second.slug)).toBe(second);
    expect(() => registry.create('Invalid Name')).toThrow('lowercase hyphenated slug');
  });
});
