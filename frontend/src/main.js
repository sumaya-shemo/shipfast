import "./style.css";

document.querySelector("#app").innerHTML = `
  <header class="topbar">
    <a class="brand" href="#"><span class="brand-mark">S</span> ShipFast</a>
    <span class="live"><i></i> SYSTEM ONLINE</span>
  </header>
  <main>
    <section class="hero">
      <p class="eyebrow">SHIPFAST DELIVERY CONTROL CENTER</p>
      <h1>Move every delivery<br/><em>forward.</em></h1>
      <p class="intro">Create shipments, track destinations, and keep your operation moving.</p>
      <div class="hero-stats">
        <div><strong id="shipment-count">—</strong><span>SHIPMENTS</span></div>
        <div><strong id="api-status">Checking</strong><span>API STATUS</span></div>
      </div>
    </section>
    <section class="workspace">
      <div class="section-heading">
        <div><p class="eyebrow">YOUR OPERATION</p><h2>Recent shipments</h2></div>
        <span class="secure">● Live data</span>
      </div>
      <form id="shipment-form" class="create-form">
        <label for="destination">New destination</label>
        <div class="form-row">
          <input id="destination" name="destination" placeholder="e.g. Dhaka, Bangladesh" minlength="2" required />
          <button type="submit">Create shipment <span>↗</span></button>
        </div>
        <p id="message" role="status"></p>
      </form>
      <div class="table-wrap">
        <table>
          <thead><tr><th>TRACKING ID</th><th>DESTINATION</th><th>STATUS</th><th>CREATED</th></tr></thead>
          <tbody id="shipments"><tr><td colspan="4" class="empty">Loading shipments…</td></tr></tbody>
        </table>
      </div>
    </section>
    <footer>SHIPFAST <span>BUILT TO MOVE · DEMO ENVIRONMENT</span></footer>
  </main>
`;

const apiStatus = document.querySelector("#api-status");
const body = document.querySelector("#shipments");
const message = document.querySelector("#message");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

async function loadShipments() {
  try {
    const [statusResponse, shipmentResponse] = await Promise.all([
      fetch("/api/status"), fetch("/api/shipments")
    ]);
    if (!statusResponse.ok || !shipmentResponse.ok) throw new Error("API unavailable");
    const shipments = await shipmentResponse.json();
    apiStatus.textContent = "Healthy";
    document.querySelector("#shipment-count").textContent = shipments.length;
    body.innerHTML = shipments.length ? shipments.map(item => `
      <tr>
        <td class="tracking">${escapeHtml(item.tracking_code)}</td>
        <td>${escapeHtml(item.destination)}</td>
        <td><span class="status">${escapeHtml(item.status)}</span></td>
        <td>${new Date(item.created_at).toLocaleDateString()}</td>
      </tr>`).join("") : '<tr><td colspan="4" class="empty">No shipments yet. Create your first one above.</td></tr>';
  } catch (_error) {
    apiStatus.textContent = "Offline";
    body.innerHTML = '<tr><td colspan="4" class="empty">Cannot connect to the API. Check the backend and database.</td></tr>';
  }
}

document.querySelector("#shipment-form").addEventListener("submit", async event => {
  event.preventDefault();
  const input = document.querySelector("#destination");
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  message.textContent = "Creating shipment…";
  try {
    const response = await fetch("/api/shipments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ destination: input.value })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Request failed");
    input.value = "";
    message.textContent = `Created ${result.tracking_code}`;
    await loadShipments();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

loadShipments();
setInterval(loadShipments, 15000);