import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

// Install pele@1.9.0 outside the repo and pass its dist/pele.js path.
if (!process.argv[2]) throw new Error("Pass the absolute path to pele@1.9.0/dist/pele.js")

const { render } = await import(pathToFileURL(resolve(process.argv[2])).href)

const areas = ["session", "seven", "trade", "development", "requests"]

const labels = [
	"Lobby to turns",
	"Resolve seven",
	"Trade",
	"Development cards",
	"Room commands",
]

const descriptions = [
	"The room finishes each event before the next: it applies the engine step, draws any pending deck or dice with its own entropy, then saves and sends each seat its view. The final placement starts the game in the same event. Paid actions require a roll; a winning Knight can finish the game before rolling.",
	"Every owing seat discards at once, in any order; after the last discard, move the robber, choose a victim, and draw one card. When a friendly robber has no open hex, the turn resumes at once. The engine also keeps a failed-draw retry with the victim locked; the room never takes it, because it settles every draw inside the same event.",
	"Only the recipient accepts or counters. A counter swaps the participants. Hands change together on acceptance.",
	"Scroll across this chart to follow all branches. Play one ready action card per turn. Its effect and a dice roll preserve that allowance; newly bought cards wait for a later turn.",
	"One tab of one seat. The room accepts a command only for the socket's own seat and only from the current state. The tab adopts only strictly newer views, and never resends an action whose answer was lost.",
]

const theme = `.pele{--pele-bg:var(--background,#fff);--pele-fg:var(--foreground,#1c1c1c);--pele-muted:var(--muted-foreground,#565656);--pele-line:var(--muted-foreground,#565656);--pele-surface:var(--card,#f5f5f5);--pele-surface-alt:var(--secondary,#e8e8e8);--pele-border:var(--muted-foreground,#565656)}@media(prefers-color-scheme:dark){.pele{--pele-bg:var(--background,#1f1f1f);--pele-fg:var(--foreground,#f5f5f5);--pele-muted:var(--muted-foreground,#b5b5b5);--pele-line:var(--muted-foreground,#b5b5b5);--pele-surface:var(--card,#292929);--pele-surface-alt:var(--secondary,#363636);--pele-border:var(--muted-foreground,#b5b5b5)}}`

const panels = []

for (const [index, area] of areas.entries()) {
	const folder = `docs/formal/${area}`
	const mermaid = await readFile(`${folder}/chart.mmd`, "utf8")
	const { svg } = render(mermaid, { limit: 1_000_000, outputLimit: 8_000_000, maxEdges: 10_000 })

	const themed = svg.replace(
		/(<svg[^>]*>)/,
		`$1<style>${theme}.pele{background:var(--pele-bg)}</style>`,
	)

	await writeFile(`${folder}/chart.svg`, themed)
	panels.push(
		`<section id="p${index}" ${index ? "hidden" : ""}><p>${descriptions[index]}</p><div class="diagram ${area === "development" ? "wide" : ""}">${themed}</div></section>`,
	)
}

const html = `<!doctype html><html><head><meta charset="utf-8"><style>${theme.replaceAll(".pele", ":root")}
:root{color-scheme:light dark}
body{font-family:var(--font-sans,system-ui);color:var(--pele-fg);margin:0}nav{display:flex;flex-wrap:wrap;gap:6px}button{font:inherit;font-size:12px;padding:8px 10px;border:1px solid var(--pele-border);border-radius:var(--radius,6px);background:var(--pele-surface-alt);color:var(--pele-fg);cursor:pointer}button[aria-selected=true]{background:var(--primary,#2463d4);color:var(--primary-foreground,#fff)}p{font-size:13px;line-height:1.5;color:var(--pele-muted)}.diagram{height:900px;overflow:auto}.diagram svg{width:100%;height:100%!important;min-width:340px}footer{font-size:12px;color:var(--pele-muted);line-height:1.5}.diagram.wide svg{width:1614px;max-width:none!important;height:1047px!important}section[hidden]{display:none}
</style></head><body><nav aria-label="Verified flows">${labels.map((label, index) => `<button aria-selected="${index === 0}" onclick="selectFlow(${index})">${label}</button>`).join("")}</nav>${panels.join("")}<footer>Bounded TLA+ models: all configured invariants pass. Idle steps, rejected inputs, repeated placements, and actions within the same visible state are hidden. These charts describe abstractions of the game room, its clients, and the engine; they do not prove liveness or the full TypeScript implementation.</footer><script>function selectFlow(index){document.querySelectorAll('section').forEach((panel,i)=>panel.hidden=i!==index);document.querySelectorAll('button').forEach((button,i)=>button.setAttribute('aria-selected',String(i===index)))}</script></body></html>`

await writeFile("docs/formal/flows.html", html)
