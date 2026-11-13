import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

// Install pele@1.9.0 outside the repo and pass its dist/pele.js path.
if (!process.argv[2]) throw new Error("Pass the absolute path to pele@1.9.0/dist/pele.js")

const { render } = await import(pathToFileURL(resolve(process.argv[2])).href)

const areas = ["session", "seven", "trade", "development", "requests"]

const labels = [
	"Placement and turns",
	"Resolve seven",
	"Trade",
	"Development cards",
	"Request recovery",
]

const descriptions = [
	"Three or four seats finish placement before deck initialization. Paid actions require a roll; a winning Knight can finish the game before rolling.",
	"Discard in roster order, move the robber, choose a victim, and retry a failed draw with that victim locked.",
	"Only the recipient accepts or counters. A counter swaps the participants. Hands change together on acceptance.",
	"Scroll across this chart to follow all branches. Play one ready action card per turn. Its effect and a dice roll preserve that allowance; newly bought cards wait for a later turn.",
	"Store a request before drawing randomness. Failures consume identity; retries and restarts make delayed results obsolete.",
]

const panels = []

for (const [index, area] of areas.entries()) {
	const folder = `docs/formal/${area}`
	const mermaid = await readFile(`${folder}/chart.mmd`, "utf8")
	const { svg } = render(mermaid, { limit: 1_000_000, outputLimit: 8_000_000, maxEdges: 10_000 })

	const themed = svg.replace(
		/(<svg[^>]*>)/,
		"$1<style>.pele{--pele-bg:transparent;--pele-fg:var(--foreground,#d8dee9);--pele-muted:var(--muted-foreground,#a9b2c0);--pele-line:var(--muted-foreground,#a9b2c0);--pele-surface:var(--card,#222831);--pele-surface-alt:var(--secondary,#303844);--pele-border:var(--muted-foreground,#a9b2c0)}</style>",
	)

	await writeFile(`${folder}/chart.svg`, themed)
	panels.push(
		`<section id="p${index}" ${index ? "hidden" : ""}><p>${descriptions[index]}</p><div class="diagram ${area === "development" ? "wide" : ""}">${themed}</div></section>`,
	)
}

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:var(--font-sans,system-ui);color:var(--foreground);margin:0}nav{display:flex;flex-wrap:wrap;gap:6px}button{font:inherit;font-size:12px;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius,6px);background:var(--secondary);color:var(--foreground);cursor:pointer}button[aria-selected=true]{background:var(--primary);color:var(--primary-foreground)}p{font-size:13px;line-height:1.5;color:var(--muted-foreground)}.diagram{height:900px;overflow:auto}.diagram svg{width:100%;height:100%!important;min-width:340px}footer{font-size:12px;color:var(--muted-foreground);line-height:1.5}.diagram.wide svg{width:1614px;max-width:none!important;height:1047px!important}section[hidden]{display:none}
</style></head><body><nav aria-label="Verified flows">${labels.map((label, index) => `<button aria-selected="${index === 0}" onclick="selectFlow(${index})">${label}</button>`).join("")}</nav>${panels.join("")}<footer>Bounded TLA+ models: all configured invariants pass. Idle steps, rejected inputs, repeated placements, and actions within the same visible state are hidden. These charts describe abstractions of local play; they do not prove liveness or the full TypeScript engine.</footer><script>function selectFlow(index){document.querySelectorAll('section').forEach((panel,i)=>panel.hidden=i!==index);document.querySelectorAll('button').forEach((button,i)=>button.setAttribute('aria-selected',String(i===index)))}</script></body></html>`

await writeFile("docs/formal/flows.html", html)
