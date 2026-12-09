export const afterResponseScript = `// Save the MCP Request in a Collection before running this script.
const scope = pm.collectionVariables;
const result = pm.response.result;
const params = pm.request.params;
const name = params && params.name;

function save(key, value) {
    if (typeof value === "string" && value) scope.set(key, value);
    else scope.unset(key);
}

if (pm.request.method === "tools/call" &&
    (name === "open_post_office" || name === "look")) {
    let data = result && result.structuredContent;
    if (!data && name === "look") {
        const part = result && result.content &&
            result.content.find(entry => entry.type === "text");
        try { data = part && JSON.parse(part.text); }
        catch { data = undefined; }
    }

    pm.test(name + " returned the room data", () => {
        pm.expect(Boolean(result && !result.isError && data && data.room)).to.equal(true);
        if (name === "open_post_office") {
            pm.expect(data.event_filter).to.have.property("subscription_key");
        } else {
            pm.expect(data.customers).to.be.an("array");
            pm.expect(data.stations).to.be.an("array");
        }
    });

    if (result && !result.isError && data) {
        const previousRoom = scope.get("office_room");
        save("office_room", data.room);
        if (data.endpoint || data.room !== previousRoom) {
            save("office_endpoint", data.endpoint);
        }
        if (data.event_filter || data.room !== previousRoom) {
            save("office_filter_room", data.event_filter && data.event_filter.room);
            save("office_subscription_key", data.event_filter && data.event_filter.subscription_key);
        }

        if (name === "look") {
            const customers = Array.isArray(data.customers) ? data.customers : [];
            const customer = customers.find(entry => entry.mood === "grumbling") ||
                customers.find(entry => entry.mood === "waiting") || customers[0];
            const stations = Array.isArray(data.stations) ? data.stations : [];
            const jammed = stations.find(station => station.status === "jammed");
            save("office_customer_id", customer && customer.id);
            save("office_item", customer && customer.item);
            save("office_jammed_station", jammed && jammed.id);
        }
    }
}

// Remember whose order went onto which station, so Hand over and Clear use the right IDs.
if (pm.request.method === "tools/call" && name === "process") {
    const station = result && !result.isError && result.structuredContent;
    pm.test("process put the order on a station", () => {
        pm.expect(Boolean(station && station.id)).to.equal(true);
    });
    if (station && station.id) {
        save("office_order_station", station.id);
        save("office_order_customer_id", station.customerId);
    }
}`;
