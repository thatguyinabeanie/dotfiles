// Reviews & tickets: a side panel with the open PRs waiting on my review, my
// own open PRs with their review state, and my Jira tickets in the current
// sprint. Click a row to open it in the browser. Refreshes every 5 minutes and
// on the refresh button; a failing source shows a one-line error in its section.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { checking, exec, setBadge, settings, theme, window } from "herdr";

const EVERY = 5 * 60 * 1000;
const JIRA = "https://civisanalytics.atlassian.net/browse/";
const JQL = "assignee = currentUser() AND sprint in openSprints() AND statusCategory != Done ORDER BY status";

// One GraphQL call fills both PR sections. `gh search prs` has no review
// state, and asking per PR would be one call each; reviewDecision comes free here.
const PR_QUERY = `query {
  review: search(query: "is:pr is:open archived:false review-requested:@me sort:updated-desc", type: ISSUE, first: 50) {
    issueCount
    nodes { ... on PullRequest { number title url updatedAt author { login } repository { name } } }
  }
  mine: search(query: "is:pr is:open archived:false author:@me sort:updated-desc", type: ISSUE, first: 50) {
    issueCount
    nodes { ... on PullRequest { number title url updatedAt isDraft reviewDecision repository { name } } }
  }
}`;

const firstLine = (s) => String(s ?? "").trim().split("\n")[0];

// exec() runs with the user's environment, and Finder launches load the login
// shell's PATH, so bare `gh` (a mise shim) and `acli` (Homebrew) normally start.
// If a program still can't start (an app launched with a bare PATH), retry it
// through a zsh login shell, which builds PATH the same way a terminal does.
// This avoids hardcoding ~/.local/share/mise/shims or /opt/homebrew paths.
async function tool(cmd, args) {
  let r;
  try {
    r = await exec(cmd, args, { timeout: 60000 });
  } catch {
    r = await exec("/bin/zsh", ["-lc", 'exec "$0" "$@"', cmd, ...args], { timeout: 60000 });
  }
  if (r.code !== 0) throw new Error(firstLine(r.stderr) || firstLine(r.stdout) || `${cmd} exited with ${r.code}`);
  return r.stdout;
}

function ago(when) {
  const min = Math.max(0, Math.floor((Date.now() - when) / 60000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export default class Reviews extends View {
  init(_props, cx) {
    this.review = { rows: [], error: null };
    this.mine = { rows: [], error: null };
    this.jira = { rows: [], error: null };
    this.loading = false;
    this.updated = 0;
    if (checking()) return;
    this.refresh(cx);
    // Data timer, once a minute: refetch when 5 minutes old, else redraw only
    // the "updated N min ago" text. Skipped while the window is hidden; render
    // catches up when it shows again.
    cx.timer.every(60000, (cx) => {
      if (!window()?.visible) return;
      if (Date.now() - this.updated >= EVERY) this.refresh(cx);
      else cx.notify();
    });
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      // Old rows stay on screen until each source answers.
      const [prs, jira] = await Promise.allSettled([
        tool("gh", ["api", "graphql", "-f", `query=${PR_QUERY}`]).then((out) => JSON.parse(out).data),
        tool("acli", ["jira", "workitem", "search", "--jql", JQL, "--fields", "key,summary,status", "--json"])
          // acli can print notices around its JSON: parse from the array's start.
          .then((out) => JSON.parse(out.slice(Math.max(0, out.indexOf("["))))),
      ]);
      if (prs.status === "fulfilled") {
        const nodes = (s) => (s?.nodes ?? []).filter((n) => n?.url);
        // total: the full match count; rows stop at the query's first 50.
        this.review = { rows: nodes(prs.value.review), total: prs.value.review?.issueCount, error: null };
        this.mine = { rows: nodes(prs.value.mine), total: prs.value.mine?.issueCount, error: null };
        const waiting = this.review.total ?? this.review.rows.length;
        setBadge(waiting ? String(waiting) : null);
      } else {
        const error = `gh: ${firstLine(prs.reason?.message ?? prs.reason)}`;
        this.review = { ...this.review, error };
        this.mine = { ...this.mine, error };
      }
      this.jira = jira.status === "fulfilled"
        ? { rows: jira.value.map((w) => ({ key: w.key, summary: w.fields?.summary ?? "", status: w.fields?.status?.name ?? "" })), error: null }
        : { ...this.jira, error: `acli: ${firstLine(jira.reason?.message ?? jira.reason)}` };
      this.updated = Date.now();
      this.loading = false;
      cx.notify();
    });
  }

  async close() {
    setBadge(null);
  }

  open(url) {
    exec("open", [url]).catch(() => null);
  }

  // Approved (green), Changes (yellow: the warmest theme color; themes expose
  // no peach/orange, and "blocked" renders red-pink in Mocha), Waiting (grey:
  // review required, no decision, or draft).
  decision(pr, t) {
    if (!pr.isDraft && pr.reviewDecision === "APPROVED") return ["Approved", t.ansi2];
    if (!pr.isDraft && pr.reviewDecision === "CHANGES_REQUESTED") return ["Changes", t.ansi3];
    return ["Waiting", t.dim];
  }

  pill(text, color) {
    return div().px(6).py(1).rounded(4).border_1().border_color(color).text_size(10).text_color(color).flex_none().child(text);
  }

  section(id, title, data, t, row) {
    return v_flex().flex_none().pt(10).pb(4)
      .child(h_flex().px(14).pb(4).gap(6).items_center()
        .child(div().text_size(11).font_semibold().text_color(t.muted).child(title))
        .child(this.pill(String(data.total ?? data.rows.length), t.border).text_color(t.muted)))
      .when(Boolean(data.error), (e) => e.child(div().px(14).py(2).text_size(11).text_color(t.ansi1).truncate().child(data.error)))
      .when(!data.rows.length && !data.error, (e) => e.child(div().px(14).py(2).text_size(11).text_color(t.dim)
        .child(this.updated ? "Nothing here" : "Loading…")))
      .children(data.rows.map((r, i) => row(r, `${id}-${i}`)))
      .when(data.total > data.rows.length, (e) => e.child(div().px(14).py(2).text_size(11).text_color(t.dim)
        .child(`Showing the ${data.rows.length} most recently updated`)));
  }

  row(id, url, t, top, bottom, right) {
    return h_flex().id(id).mx(6).px(8).py(5).gap(8).items_center().rounded(7).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.open(url))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().min_w(0).gap(6).text_size(12.5).children(top))
        .child(div().text_size(11).text_color(t.dim).truncate().child(bottom)))
      .when(Boolean(right), (e) => e.child(right));
  }

  prTitle(pr, t) {
    return [
      div().flex_none().text_color(t.muted).child(`${pr.repository?.name ?? ""} #${pr.number}`),
      div().flex_1().min_w(0).truncate().child(pr.title),
    ];
  }

  render(cx) {
    const t = theme();
    const mono = settings().font_family ?? settings().font ?? "JetBrains Mono";
    // Catch up after the window was hidden past a refresh.
    if (!checking() && !this.loading && this.updated && window()?.visible && Date.now() - this.updated >= EVERY) this.refresh(cx);

    return v_flex().id("reviews").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .child(h_flex().h(32).flex_none().px(14).gap(8).items_center()
        .child(div().text_size(12.5).font_medium().child("Reviews & tickets"))
        .child(div().text_size(11).text_color(t.dim).child(this.updated ? `updated ${ago(this.updated)}` : "loading…"))
        .child(div().flex_1())
        .child(div().id("reviews-refresh").p(4).rounded(5).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.refresh(cx))
          .child(svg("mods/reviews/refresh.svg").size(13).text_color(this.loading ? t.accent : t.muted)
            .when(this.loading, (e) => e.spin(900)))))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("reviews-list").absolute().inset_0().overflow_y_scroll().pb(8)
          .child(this.section("review", "Needs my review", this.review, t, (pr, id) =>
            this.row(id, pr.url, t, this.prTitle(pr, t), `${pr.author?.login ?? "ghost"} · updated ${ago(Date.parse(pr.updatedAt))}`)))
          .child(this.section("mine", "My PRs", this.mine, t, (pr, id) => {
            const [word, color] = this.decision(pr, t);
            return this.row(id, pr.url, t, this.prTitle(pr, t),
              `${pr.isDraft ? "draft · " : ""}updated ${ago(Date.parse(pr.updatedAt))}`, this.pill(word, color));
          }))
          .child(this.section("jira", "My Jira tickets · current sprint", this.jira, t, (w, id) =>
            this.row(id, JIRA + w.key, t, [
              div().flex_none().font_family(mono).text_color(t.ansi4).child(w.key),
              div().flex_1().min_w(0).truncate().child(w.summary),
            ], w.status))))
        .child(Scrollbar.vertical("reviews-list").absolute().inset_0()));
  }
}
