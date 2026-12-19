import React, { useEffect, useState } from "react";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import mammoth from "mammoth/mammoth.browser";
import { createClient } from "@supabase/supabase-js";
import { Turnstile } from "@marsidev/react-turnstile";
import { motion } from "framer-motion";
import {
  Search, BookOpen, FileText, FlaskConical, GraduationCap,
  ArrowUpRight, Sparkles, Menu, X, UploadCloud, LibraryBig,
  Layers3, Command, CheckCircle2, BookMarked, Crown, LogIn,
  LogOut, Mail, BadgeIndianRupee, Home, ShieldCheck, Globe2, UserRound,
  Files, Columns2, Maximize2, Minimize2, FileX2, Plus, ArrowLeft
} from "lucide-react";

const departments = ["CSE", "IT", "AI & DS", "AI & ML", "ECE", "EEE", "Mechanical", "Civil"];

const resourceTypes = [
  "All resources",
  "CIE question papers",
  "Semester question papers",
  "Lab practical questions",
  "Lab manuals",
  "Study materials"
];

const sems = { 1: [1, 2], 2: [3, 4], 3: [5, 6], 4: [7, 8] };

const supabase =
  import.meta.env.VITE_SUPABASE_URL &&
  import.meta.env.VITE_SUPABASE_ANON_KEY
    ? createClient(
        import.meta.env.VITE_SUPABASE_URL,
        import.meta.env.VITE_SUPABASE_ANON_KEY
      )
    : null;

export default function App() {
  const [department, setDepartment] = useState("CSE");
  const [year, setYear] = useState("2");
  const [semester, setSemester] = useState("4");
  const [type, setType] = useState("All resources");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [admin, setAdmin] = useState(false);
  const [menu, setMenu] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [session, setSession] = useState(null);
  const [account, setAccount] = useState(null);
  const [accountLoading, setAccountLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [payMessage, setPayMessage] = useState("");
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);

  async function refreshAccount(currentSession = session) {
    if (!currentSession?.access_token) {
      setAccount(null);
      return;
    }
    try {
      const response = await fetch("/api/account", {
        headers: { Authorization: `Bearer ${currentSession.access_token}` }
      });
      const data = await response.json();
      if (response.ok) setAccount(data);
      else console.error("Account error:", data.error);
    } catch (err) {
      console.error("Could not refresh account:", err);
    }
  }

  useEffect(() => {
    if (!supabase) {
      setAccountLoading(false);
      return;
    }
    let alive = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!alive) return;
      setSession(data.session);
      if (data.session) await refreshAccount(data.session);
      if (alive) setAccountLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (next) setTimeout(() => refreshAccount(next), 0);
      else setAccount(null);
    });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, []);

  async function search(e) {
    e?.preventDefault();
    if (query.trim().length < 2) {
      setError("Enter at least two characters.");
      return;
    }
    if (!session) {
      setAuthOpen(true);
      setError("Sign in with your email to use academic search.");
      return;
    }
    setLoading(true);
    setError("");
    setSearched(true);
    const params = new URLSearchParams({ q: query.trim(), department, year, semester });
    if (type !== "All resources") params.set("type", type);
    try {
      const response = await fetch(`/api/search?${params}`, {
        headers: { Authorization: `Bearer ${session.access_token}` }
      });
      const data = await response.json();
      if (response.status === 402) {
        setResults([]);
        setError(data.error || "Your free searches for this 24-hour window are finished.");
        await refreshAccount();
        return;
      }
      if (!response.ok) throw new Error(data.error || "Search failed.");
      setResults(data.results || []);
      await refreshAccount();
      if (!data.results?.length) {
        setError("No matches found. Ask your administrator to upload the relevant PDFs.");
      }
    } catch (err) {
      setResults([]);
      setError(err.message || "Search service unavailable. Check deployment configuration.");
    } finally {
      setLoading(false);
    }
  }

  async function buyMonthlyPass() {
    if (!session) {
      setAuthOpen(true);
      return;
    }
    if (!policyAccepted) {
      setPayMessage("Please read and accept the monthly subscription and refund policy before payment.");
      return;
    }
    if (!window.Razorpay) {
      setPayMessage("Payment checkout did not load. Refresh the page and try again.");
      return;
    }
    setPaying(true);
    setPayMessage("");
    try {
      const orderResponse = await fetch("/api/create-order", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json"
        },
        body: "{}"
      });
      const order = await orderResponse.json();
      if (!orderResponse.ok) throw new Error(order.error || "Could not start payment.");
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: "VIMAL College Hub",
        description: "30-day unlimited academic search pass",
        order_id: order.orderId,
        prefill: { email: session.user.email },
        theme: { color: "#b18d4c" },
        handler: async (response) => {
          try {
            const verify = await fetch("/api/verify-payment", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${session.access_token}`,
                "Content-Type": "application/json"
              },
              body: JSON.stringify(response)
            });
            const result = await verify.json();
            if (!verify.ok) throw new Error(result.error || "Payment verification failed.");
            setPayMessage("Payment verified. Your unlimited search pass is active for one month.");
            await refreshAccount();
          } catch (err) {
            setPayMessage(err.message || "Payment verification is pending. Please contact support with your payment ID.");
          }
        },
        modal: {
          ondismiss: () => setPayMessage("Payment window closed. No membership was activated unless payment was completed and verified.")
        }
      });
      checkout.on("payment.failed", (response) => {
        setPayMessage(response.error?.description || "Payment failed. Please try again.");
      });
      checkout.open();
    } catch (err) {
      setPayMessage(err.message || "Payment could not be started.");
    } finally {
      setPaying(false);
    }
  }

  async function signOut() {
    await supabase?.auth.signOut();
    setResults([]);
    setSearched(false);
    setPayMessage("");
  }

  const freeRemaining = account?.remaining ?? 0;
  const rawStudentName =
    session?.user?.user_metadata?.full_name ||
    session?.user?.user_metadata?.name ||
    session?.user?.email?.split("@")[0] ||
    "Student";
  const studentName = String(rawStudentName)
    .replace(/[._-]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

  return (
    <div className="app">
      <header className="nav vimal-nav" id="top">
        <a className="brand vimal-brand" href="#top" aria-label="VIMAL HUB home">
          <span className="brandicon"><BookOpen size={31} /></span>
          <span>VIMAL HUB<small>ACADEMIC PORTAL FOR COLLEGE STUDENTS</small></span>
        </a>
        <button className="hamb" aria-label="Toggle navigation" onClick={() => setMenu(!menu)}>
          {menu ? <X /> : <Menu />}
        </button>
        <nav className={menu ? "links show vimal-links" : "links vimal-links"}>
          <a className="nav-home" href="#top" onClick={() => setMenu(false)}><Home size={17} /> Home</a>
          <a href="#explore" onClick={() => setMenu(false)}><Search size={17} /> Search</a>
          <button onClick={() => { setAdmin(true); setMenu(false); }}><UploadCloud size={17} /> Upload</button>
          <a className="nav-premium" href="#membership" onClick={() => setMenu(false)}><Crown size={18} /> Premium</a>
          <button onClick={() => { setAdmin(true); setMenu(false); }}><ShieldCheck size={17} /> Admin</button>
        </nav>
        <button className="student-gmail" onClick={() => session ? signOut() : setAuthOpen(true)}
          title={session ? "Sign out" : "Student sign in"}>
          <span className="google-g">G</span><span>{session ? studentName : "Student sign in"}</span>
          <span className="gmail-chevron">⌄</span>
        </button>
      </header>

      <main>
        {viewerOpen ? (
          <MultiPdfViewer
            session={session}
            department={department} setDepartment={setDepartment}
            year={year} setYear={setYear}
            semester={semester} setSemester={setSemester}
            type={type} setType={setType}
            onBack={() => setViewerOpen(false)}
            onSignIn={() => setAuthOpen(true)}
            onAccountRefresh={refreshAccount}
          />
        ) : (
        <>
          <section className="hero vimal-hero">
            <div className="hero-slogan">
              <div className="slogan-copy">
                <h1>Learn <span>•</span> <em>Explore</em> <span>•</span> Excel</h1>
                <p>Knowledge is Power... and with God, you can achieve more.</p>
              </div>
              <div className="slogan-globe" aria-hidden="true"><Globe2 /></div>
            </div>
            <BibleVerseTicker />
            <div className="welcome-founder-grid">
              <section className="welcome-panel">
                <div className="welcome-avatar"><UserRound size={58} /></div>
                <div className="welcome-copy">
                  <span className="student-label"><GraduationCap size={16} /> STUDENT PORTAL</span>
                  <h2>Welcome back, <strong>{session ? studentName : "Student"}!</strong></h2>
                  <h3>Your learning journey continues...</h3>
                  <p>Discover knowledge. Explore resources. Achieve more.</p>
                </div>
              </section>
              <section className="founder-showcase" aria-label="Founder Vimal">
                <div className="founder-copy">
                  <span className="founder-kicker">FOUNDER</span>
                  <strong className="founder-name">VIMAL</strong>
                  <p>“Dream Big... Learn More...<br />Achieve Higher...”</p>
                  <span className="founder-signature">– Vimal</span>
                </div>
                <img src="/founder-portrait.png" alt="Founder Vimal" />
              </section>
            </div>
            <div className="quick-actions">
              <a className="quick-card quick-search" href="#explore"><Search size={42} /><span><b>Search Content</b><small>Find Now →</small></span></a>
              <button className="quick-card quick-upload" onClick={() => setAdmin(true)}><UploadCloud size={44} /><span><b>Upload PDFs</b><small>Upload →</small></span></button>
              <a className="quick-card quick-premium" href="#membership"><Crown size={44} /><span><b>Premium Access</b><small>Get Access →</small></span></a>
              <button className="quick-card quick-admin" onClick={() => setAdmin(true)}><ShieldCheck size={44} /><span><b>Admin Panel</b><small>Login →</small></span></button>
              <button className="quick-card quick-multiview" onClick={() => { setViewerOpen(true); setMenu(false); }}>
                <Files size={44} /><span><b>Multi PDF Viewer</b><small>Open multiple PDFs →</small></span>
              </button>
            </div>
          </section>

          <section className="section account-area" id="membership" aria-label="Student account and membership">
            <div className="account-card">
              <div>
                <div className="eyebrow dark">STUDENT SEARCH PASS</div>
                <h3>{session ? `Welcome back, ${studentName}!` : "Sign in to start searching"}</h3>
                <p>
                  {session
                    ? accountLoading ? "Loading your plan…"
                    : account?.isPremium
                    ? `Unlimited searches active until ${new Date(account.expiresAt).toLocaleDateString("en-IN")}.`
                    : `Free plan: ${freeRemaining} of ${account?.freeLimit ?? 10} searches remaining in your 24-hour window.`
                    : "Create a free account with your email. Free members get 10 searches in each rolling 24-hour window."}
                </p>
              </div>
              <div className="pass-actions">
                {session && !account?.isPremium && (
                  <div className="subscription-policy" style={{
                    width: "100%", maxWidth: 520, padding: 14, marginBottom: 12,
                    border: "1px solid rgba(177,141,76,.45)", borderRadius: 12,
                    background: "rgba(177,141,76,.08)", color: "inherit", textAlign: "left"
                  }}>
                    <strong>Monthly subscription & refund policy</strong>
                    <ul style={{ margin: "8px 0 12px", paddingLeft: 20, lineHeight: 1.55 }}>
                      <li>Price: ₹10 for 30 days from successful payment activation.</li>
                      <li>Includes unlimited searches in Normal Search and Multi PDF Viewer during the active period.</li>
                      <li>This is a one-time 30-day pass. It does not renew automatically.</li>
                      <li>At expiry, the account returns to the free plan: 10 searches in a rolling 24-hour window.</li>
                      <li>After activation, subscription fees are generally non-refundable, except where a refund is required by applicable law or for issues such as duplicate payment, a failed transaction with money deducted, or successful payment without activation.</li>
                    </ul>
                    <label style={{ display: "flex", alignItems: "flex-start", gap: 9, cursor: "pointer", lineHeight: 1.45 }}>
                      <input type="checkbox" checked={policyAccepted}
                        onChange={(event) => setPolicyAccepted(event.target.checked)}
                        style={{ marginTop: 3, flex: "0 0 auto" }} />
                      <span>I have read and agree to the 30-day subscription, expiry and refund policy.</span>
                    </label>
                  </div>
                )}
                {session ? (
                  <>
                    <span className={account?.isPremium ? "plan-pill active" : "plan-pill"}>
                      {account?.isPremium ? <><Crown size={14} /> UNLIMITED</> : "FREE PLAN"}
                    </span>
                    {!account?.isPremium && (
                      <button className="buy-button" onClick={buyMonthlyPass} disabled={paying || !policyAccepted}>
                        <BadgeIndianRupee size={16} />{paying ? "Preparing…" : "Get 1 month unlimited · ₹10"}
                      </button>
                    )}
                    <button className="text-button" onClick={signOut}>Sign out</button>
                  </>
                ) : (
                  <button className="buy-button" onClick={() => setAuthOpen(true)}><Mail size={16} /> Student sign in</button>
                )}
              </div>
            </div>
            {payMessage && <div className="notice">{payMessage}</div>}
          </section>

          <AdSlot slot={import.meta.env.VITE_ADSENSE_SLOT_TOP} label="Advertisement" />

          <section className="search section" id="explore">
            <div className="section-head">
              <div>
                <div className="eyebrow dark">DISCOVER YOUR MATERIAL</div>
                <h2>What are you <em>looking for?</em></h2>
                <p>Search by concept, question, subject or keyword. We'll locate the unit and page.</p>
              </div>
              <div className="searchbadge"><Search /></div>
            </div>
            <form className="panel" onSubmit={search}>
              <div className="query">
                <Search />
                <input value={query} onChange={(e) => setQuery(e.target.value)}
                  placeholder="Try “AVL tree rotation”, “normalization”, “pipelining”…"/>
                <kbd>ENTER ↵</kbd>
              </div>
              <div className="filters">
                <label><small>DEPARTMENT</small>
                  <select value={department} onChange={(e) => setDepartment(e.target.value)}>
                    {departments.map((x) => <option key={x}>{x}</option>)}
                  </select>
                </label>
                <label><small>YEAR</small>
                  <select value={year} onChange={(e) => { setYear(e.target.value); setSemester(String(sems[e.target.value][0])); }}>
                    {[1, 2, 3, 4].map((x) => <option key={x} value={x}>Year {x}</option>)}
                  </select>
                </label>
                <label><small>SEMESTER</small>
                  <select value={semester} onChange={(e) => setSemester(e.target.value)}>
                    {sems[year].map((x) => <option key={x} value={x}>Semester {x}</option>)}
                  </select>
                </label>
                <label className="type"><small>RESOURCE TYPE</small>
                  <select value={type} onChange={(e) => setType(e.target.value)}>
                    {resourceTypes.map((x) => <option key={x}>{x}</option>)}
                  </select>
                </label>
                <button className="searchbtn" disabled={loading}><Search size={16} />{loading ? "Searching…" : "Search library"}</button>
              </div>
            </form>
            <div className="hint"><Sparkles size={14} /><span><b>Smart tip:</b> You don't need to select a unit. Search across Units 1–5 and we'll find where the topic appears.{" "}
              {!session && "Sign in first; free accounts receive 10 searches in each rolling 24-hour window."}</span></div>
            {error && <div className="notice">{error}
              {(error.includes("free daily") || error.includes("free searches")) && (
                <button className="inline-upgrade" onClick={buyMonthlyPass}>Unlock unlimited for ₹10</button>
              )}
            </div>}
            {searched && results.length > 0 && (
              <div className="results">
                <div className="resulthead"><div><div className="eyebrow dark">SEARCH INTELLIGENCE</div>
                  <h3>{results.length} matching results</h3></div><span>For “{query}”</span></div>
                {results.map((r, i) => (
                  <motion.article className="result" initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
                    key={`${r.id}-${r.page}`}>
                    <div className="pdficon"><FileText /><small>PDF</small></div>
                    <div className="resultbody">
                      <div className="tags"><span>{r.department}</span><span>YEAR {r.year}</span>
                        <span>SEM {r.semester}</span>{r.unit && <b>UNIT {r.unit}</b>}</div>
                      <h4>{r.title}</h4><p>{r.excerpt}</p>
                      <div className="meta"><span><BookOpen />{r.subject}</span>
                        <span><Layers3 />{r.resourceType}</span><span><FileText />Page {r.page}</span></div>
                    </div>
                    <button
  className="open"
  onClick={() => {
    if (r.fileUrl) {
      const isPdf = String(r.original_filename || "")
        .toLowerCase()
        .endsWith(".pdf");

      const url = isPdf
        ? `${r.fileUrl}#page=${r.page || 1}`
        : r.fileUrl;

      window.open(url, "_blank", "noopener,noreferrer");
    }
  }}
  disabled={!r.fileUrl}
>
  Preview Document <ArrowUpRight size={15} />
</button>
                  </motion.article>
                ))}
              </div>
            )}
            <AdSlot slot={import.meta.env.VITE_ADSENSE_SLOT_RESULTS} label="Sponsored learning resources" />
          </section>

          <section className="section feature-section" id="features">
            <div className="eyebrow dark">YOUR COMPLETE STUDY SPACE</div>
            <h2>Everything for your <em>semester.</em></h2>
            <p className="sub">Organised resources, one connected library.</p>
            <div className="featuregrid">
              <Feature icon={<FileText />} n="01" title="CIE question papers" desc="Previous internal assessment papers organised by subject and semester." />
              <Feature icon={<GraduationCap />} n="02" title="Semester papers" desc="Previous university examination papers to practise with confidence." />
              <Feature icon={<FlaskConical />} n="03" title="Lab & practicals" desc="Experiments, viva questions, practical exercises and lab manuals." />
              <Feature icon={<BookMarked />} n="04" title="Unit-wise materials" desc="Notes and study PDFs across all five units with concept-level search." />
            </div>
          </section>

          <section className="how" id="how">
            <div className="howinner section">
              <div>
                <div className="eyebrow">BEYOND FILE NAMES</div>
                <h2>Search the <em>knowledge</em><br />inside every PDF.</h2>
                <p>Each uploaded PDF is processed page by page. Search remembers the content and exact location, so a topic in Unit 4 can be found without opening five separate files.</p>
                <a className="primary" href="#explore">Try topic search <ArrowUpRight size={17} /></a>
              </div>
              <div className="steps">
                {[
                  ["01", "Upload", "Approved users add the resource and academic details."],
                  ["02", "Extract & index", "The backend extracts and indexes each page."],
                  ["03", "Discover", "Students search a concept and see matching pages."],
                  ["04", "Open & study", "Open the original resource at the matching page."]
                ].map(([n, t, d]) => (
                  <div className="step" key={n}><span>{n}</span><div><b>{t}</b><small>{d}</small></div><CheckCircle2 /></div>
                ))}
                <div className="stamp"><Command /> CONTENT-AWARE SEARCH</div>
              </div>
            </div>
          </section>
        </>
        )}
      </main>

      <footer>
        <div className="brand"><span className="brandicon"><LibraryBig /></span>VIMAL<span className="gold"> HUB</span></div>
        <p>Created by <b>Vimal</b> · A better way to find what you need to learn.</p>
        <small>© {new Date().getFullYear()} VIMAL HUB · ACADEMIC PORTAL · <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a></small>
      </footer>

      {admin && <Admin session={session} onClose={() => setAdmin(false)}
        onSignIn={() => { setAdmin(false); setAuthOpen(true); }} />}
      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} onSuccess={() => setAuthOpen(false)} />}
    </div>
  );
}

const bibleVerses = [
  { text: "Be strong and of a good courage; be not afraid, neither be thou dismayed.", reference: "JOSHUA 1:9" },
  { text: "I can do all things through Christ which strengtheneth me.", reference: "PHILIPPIANS 4:13" },
  { text: "The Lord is my shepherd; I shall not want.", reference: "PSALM 23:1" },
  { text: "Trust in the Lord with all thine heart; and lean not unto thine own understanding.", reference: "PROVERBS 3:5" },
  { text: "With God all things are possible.", reference: "MATTHEW 19:26" },
  { text: "Thy word is a lamp unto my feet, and a light unto my path.", reference: "PSALM 119:105" },
  { text: "The Lord is my light and my salvation; whom shall I fear?", reference: "PSALM 27:1" },
  { text: "Let all that ye do be done in love.", reference: "1 CORINTHIANS 16:14" },
  { text: "For we walk by faith, not by sight.", reference: "2 CORINTHIANS 5:7" },
  { text: "Commit thy works unto the Lord, and thy thoughts shall be established.", reference: "PROVERBS 16:3" }
];

function BibleVerseTicker() {
  const [verseIndex, setVerseIndex] = useState(0);
  useEffect(() => {
    const interval = window.setInterval(
      () => setVerseIndex((current) => (current + 1) % bibleVerses.length),
      15000
    );
    return () => window.clearInterval(interval);
  }, []);
  const verse = bibleVerses[verseIndex];
  const nextVerse = bibleVerses[(verseIndex + 1) % bibleVerses.length];

  return (
    <section className="verse-ribbon" aria-live="polite" aria-label="Continuously changing Bible verses">
      <div className="verse-cross" aria-hidden="true">✝</div>
      <div className="verse-marquee-window">
        <motion.div key={verseIndex} className="verse-marquee-track"
          initial={{ x: "35%", opacity: 0.25 }} animate={{ x: ["35%", "-100%"], opacity: 1 }}
          transition={{ duration: 14.5, ease: "linear" }}>
          <span>“{verse.text}”</span><b>– {verse.reference}</b><i className="verse-separator">✦</i>
          <span>“{nextVerse.text}”</span><b>– {nextVerse.reference}</b>
        </motion.div>
      </div>
      <div className="verse-arrows" aria-hidden="true">»</div>
    </section>
  );
}

function AdSlot({ slot, label }) {
  const client = import.meta.env.VITE_ADSENSE_CLIENT;
  useEffect(() => {
    if (!client || typeof window === "undefined") return;
    let script = document.querySelector("script[data-vimal-ads]");
    if (!script) {
      script = document.createElement("script");
      script.async = true;
      script.crossOrigin = "anonymous";
      script.dataset.vimalAds = "true";
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
      document.head.appendChild(script);
    }
    if (slot) {
      const push = () => { try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (_) {} };
      if (script.dataset.loaded === "true") push();
      else script.addEventListener("load", () => { script.dataset.loaded = "true"; push(); }, { once: true });
    }
  }, [client, slot]);
  return (
    <div className="ad-wrap">
      <div className="ad-label">{label}</div>
      {client && slot ? (
        <ins className="adsbygoogle ad-unit" style={{ display: "block" }}
          data-ad-client={client} data-ad-slot={slot} data-ad-format="auto" data-full-width-responsive="true" />
      ) : (
        <div className="ad-placeholder"><b>VIMAL College Hub · Sponsored space</b>
          <span>Advertisement space — connect an approved ad account or contact us for sponsorship.</span></div>
      )}
    </div>
  );
}

function AuthModal({ onClose, onSuccess, initialMode = "login" }) {
  const [mode, setMode] = useState(initialMode);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaVersion, setCaptchaVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;

  function resetCaptcha() {
    setCaptchaToken("");
    setCaptchaVersion((version) => version + 1);
  }

  async function submit(event) {
    event.preventDefault();

    if (!supabase) {
      setMessage("Supabase authentication is not configured.");
      return;
    }
    if (mode !== "reset" && !siteKey) {
      setMessage("CAPTCHA Site Key is missing. Check Vercel environment variables.");
      return;
    }
    if (mode !== "reset" && !captchaToken) {
      setMessage("Please complete the CAPTCHA verification first.");
      return;
    }
    if (mode !== "forgot" && password.length < 6) {
      setMessage("Password must contain at least 6 characters.");
      return;
    }
    if ((mode === "register" || mode === "reset") && password !== confirmPassword) {
      setMessage("Passwords do not match.");
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      let result;

      if (mode === "login") {
        result = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
          options: { captchaToken }
        });
        if (result.error) throw result.error;
        onSuccess();
        return;
      }

      if (mode === "register") {
        result = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            captchaToken,
            emailRedirectTo: window.location.origin
          }
        });
        if (result.error) throw result.error;
        setMessage("Registration successful! Please check your email and click the verification link before signing in.");
        setMode("login");
        setPassword("");
        setConfirmPassword("");
        return;
      }

      if (mode === "forgot") {
        result = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
          captchaToken
        });
        if (result.error) throw result.error;
        setMessage("Password reset email sent. Open the email and click the reset link.");
        return;
      }

      if (mode === "reset") {
        result = await supabase.auth.updateUser({ password });
        if (result.error) throw result.error;
        setMessage("Your password has been changed successfully. Please sign in.");
        setMode("login");
        setPassword("");
        setConfirmPassword("");
      }
    } catch (err) {
      setMessage(err.message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
      if (mode !== "reset") resetCaptcha();
    }
  }

  return (
    <div className="backdrop" onMouseDown={onClose}>
      <div className="modal auth-modal" onMouseDown={(event) => event.stopPropagation()}>
        <button className="close" onClick={onClose} type="button"><X /></button>
        <div className="eyebrow dark">VIMAL HUB • STUDENT ACCOUNT</div>
        <h2>
          {mode === "login" && "Welcome Back"}
          {mode === "register" && "Create Student Account"}
          {mode === "forgot" && "Forgot Password?"}
          {mode === "reset" && "Set New Password"}
        </h2>
        <p>
          {mode === "login" && "Sign in to access your academic resources."}
          {mode === "register" && "Register with your college email address."}
          {mode === "forgot" && "We will send a password reset link to your email."}
          {mode === "reset" && "Enter your new password below."}
        </p>

        <form onSubmit={submit}>
          {mode !== "reset" && (
            <label>
              Email address
              <input type="email" autoComplete="email" value={email}
                onChange={(event) => setEmail(event.target.value)} required
                placeholder="you@example.com" disabled={busy} />
            </label>
          )}
          {mode !== "forgot" && (
            <label>
              {mode === "reset" ? "New password" : "Password"}
              <input type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password} onChange={(event) => setPassword(event.target.value)}
                required minLength={6} placeholder="At least 6 characters" disabled={busy} />
            </label>
          )}
          {(mode === "register" || mode === "reset") && (
            <label>
              Confirm password
              <input type="password" autoComplete="new-password" value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)} required
                minLength={6} placeholder="Enter password again" disabled={busy} />
            </label>
          )}

          {mode === "login" && (
            <button type="button" className="text-button" onClick={() => {
              setMode("forgot"); setMessage(""); resetCaptcha();
            }}>Forgot password?</button>
          )}
          {mode === "forgot" && (
            <button type="button" className="text-button" onClick={() => {
              setMode("reset"); setMessage(""); resetCaptcha();
            }}>I have opened the password reset link</button>
          )}
          {mode === "reset" && (
            <p className="notice">Open the password reset link from your email first. This page needs an active Supabase password recovery session.</p>
          )}

          {mode !== "reset" && (
            <div style={{ margin: "18px 0", display: "flex", justifyContent: "center" }}>
              {siteKey ? (
                <Turnstile key={captchaVersion} siteKey={siteKey}
                  onSuccess={(token) => setCaptchaToken(token)}
                  onExpire={() => setCaptchaToken("")}
                  onError={() => {
                    setCaptchaToken("");
                    setMessage("CAPTCHA could not load. Please refresh and try again.");
                  }} />
              ) : <div className="notice">CAPTCHA Site Key is not configured.</div>}
            </div>
          )}

          <button className="searchbtn full" type="submit"
            disabled={busy || (mode !== "reset" && (!captchaToken || !siteKey))}>
            {busy ? "Please wait..." : mode === "login" ? "Sign In"
              : mode === "register" ? "Create Account"
              : mode === "forgot" ? "Send Reset Link" : "Update Password"}
          </button>
          {message && <div className="notice">{message}</div>}

          {mode === "login" && (
            <p style={{ textAlign: "center", marginTop: 16 }}>
              New student?{" "}
              <button type="button" className="text-button" onClick={() => {
                setMode("register"); setMessage(""); resetCaptcha();
              }}>Create an account</button>
            </p>
          )}
          {mode !== "login" && (
            <button type="button" className="text-button" onClick={() => {
              setMode("login"); setPassword(""); setConfirmPassword("");
              setMessage(""); resetCaptcha();
            }}>Back to Sign In</button>
          )}
        </form>
      </div>
    </div>
  );
}

function Feature({ icon, n, title, desc }) {
  return (
    <motion.div className="feature" whileHover={{ y: -5 }}>
      <div className="featuretop"><span>{icon}</span>{n}</div>
      <h3>{title}</h3><p>{desc}</p><ArrowUpRight className="featurearrow" />
    </motion.div>
  );
}

/* UPLOAD ACCESS REQUEST + ADMIN APPROVAL + MULTI-FORMAT UPLOAD */

function Admin({ session, onClose, onSignIn }) {
  const [status, setStatus] = useState("");
  const [uploadSuccess, setUploadSuccess] = useState(null);
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState([]);
  const [request, setRequest] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [requests, setRequests] = useState([]);
  const [loadingAccess, setLoadingAccess] = useState(true);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [requestBusy, setRequestBusy] = useState(false);
  const [f, setF] = useState({
    title: "", department: "CSE", year: "2", semester: "4", unit: "1",
    subject: "", subjectCode: "", resourceType: "Study materials"
  });

  const MAX_SIZE = 30 * 1024 * 1024;
  const BUCKET = import.meta.env.VITE_SUPABASE_BUCKET || "academic-pdfs";
  const allowedTypes = {
    pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    csv: "text/csv", txt: "text/plain", rtf: "application/rtf"
  };

  async function readJson(response) {
    const body = await response.text();
    let data = {};
    try { data = body ? JSON.parse(body) : {}; }
    catch { throw new Error(`Server returned an invalid response (HTTP ${response.status}).`); }
    if (!response.ok) throw new Error(data.error || data.message || `Request failed (HTTP ${response.status}).`);
    return data;
  }

  async function loadAccess() {
    if (!session?.access_token) {
      setLoadingAccess(false);
      return;
    }
    setLoadingAccess(true);
    try {
      const response = await fetch("/api/upload-access-request", {
        headers: { Authorization: `Bearer ${session.access_token}` }
      });
      const data = await readJson(response);
      setRequest(data.request || null);
    } catch (err) {
      setStatus(`Could not load your upload permission: ${err.message}`);
    } finally {
      setLoadingAccess(false);
    }
  }

  async function loadAdminRequests() {
    if (!session?.access_token) return;
    setLoadingRequests(true);
    try {
      const response = await fetch("/api/admin-upload-requests", {
        headers: { Authorization: `Bearer ${session.access_token}` }
      });
      if (response.status === 403) {
        setIsAdmin(false);
        setRequests([]);
        return;
      }
      const data = await readJson(response);
      setIsAdmin(true);
      setRequests(data.requests || []);
    } catch (err) {
      setIsAdmin(false);
      console.warn("Admin request list unavailable:", err);
    } finally {
      setLoadingRequests(false);
    }
  }

  useEffect(() => {
    if (!session?.access_token) {
      setLoadingAccess(false);
      setIsAdmin(false);
      return;
    }
    loadAccess();
    loadAdminRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.access_token]);

  async function requestUploadAccess() {
    if (!session?.access_token) return onSignIn();
    setRequestBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/upload-access-request", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({})
      });
      const data = await readJson(response);
      setRequest(data.request || null);
      setStatus(data.message || "Your upload access request has been submitted.");
    } catch (err) {
      setStatus(err.message || "Could not submit your request.");
    } finally {
      setRequestBusy(false);
    }
  }

  async function reviewRequest(requestId, action) {
    setRequestBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/admin-upload-requests", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ requestId, action })
      });
      await readJson(response);
      await loadAdminRequests();
      setStatus(action === "approve"
        ? "Upload request approved. Permission will expire automatically after 10 days."
        : "Upload request rejected.");
    } catch (err) {
      setStatus(err.message || "Could not update the request.");
    } finally {
      setRequestBusy(false);
    }
  }

  const permissionActive =
    request?.status === "approved" &&
    request?.expires_at &&
    new Date(request.expires_at).getTime() > Date.now();

  const upd = (event) => setF((old) => ({ ...old, [event.target.name]: event.target.value }));
  function chooseFiles(event) {
    setFiles(Array.from(event.target.files || []));
    setStatus("");
  }

  async function uploadOne(file, index) {
    const extension = file.name.split(".").pop().toLowerCase();
    const contentType = allowedTypes[extension];
    if (!contentType) throw new Error(`${file.name}: unsupported file format.`);
    if (file.size <= 0 || file.size > MAX_SIZE) throw new Error(`${file.name}: each file must be between 1 byte and 30 MB.`);
    if (!supabase) throw new Error("Supabase is not configured in this deployment.");

    setStatus(`Preparing ${index + 1}/${files.length}: ${file.name}`);
    const metadata = { ...f, filename: file.name, size: file.size, contentType };
    const signedResponse = await fetch("/api/admin-upload", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`
      },
      body: JSON.stringify(metadata)
    });
    const signed = await readJson(signedResponse);

    setStatus(`Uploading ${index + 1}/${files.length}: ${file.name}`);
    const uploadBucket = signed.bucket || BUCKET;
    const { error: storageError } = await supabase.storage.from(uploadBucket)
      .uploadToSignedUrl(signed.storagePath, signed.token, file, {
        contentType: signed.contentType || contentType, upsert: false
      });
    if (storageError) throw new Error(`${file.name}: ${storageError.message}`);

    setStatus(`Indexing ${index + 1}/${files.length}: ${file.name}`);
    const finalizeResponse = await fetch("/api/admin-finalize", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`
      },
      body: JSON.stringify({
        ...metadata, storagePath: signed.storagePath, bucket: uploadBucket,
        ticketId: signed.ticketId
      })
    });
    return readJson(finalizeResponse);
  }

  async function submit(event) {
    event.preventDefault();
    setStatus("");
    if (!session?.access_token) return setStatus("Sign in with your student email first.");
    if (!permissionActive) return setStatus("Your upload permission is not active. Request approval first.");
    if (!f.title.trim() || !f.subject.trim() || !f.subjectCode.trim()) return setStatus("Enter the resource title, course / subject name and subject code.");
    if (!files.length) return setStatus("Choose one or more files first.");

    const invalid = files.find((file) => {
      const extension = file.name.split(".").pop().toLowerCase();
      return !allowedTypes[extension] || file.size <= 0 || file.size > MAX_SIZE;
    });
    if (invalid) {
      const extension = invalid.name.split(".").pop().toLowerCase();
      setStatus(!allowedTypes[extension] ? `${invalid.name}: unsupported format.` :
        `${invalid.name}: file size must be between 1 byte and 30 MB.`);
      return;
    }

    setBusy(true);
    let succeeded = 0;
    let notIndexed = 0;
    const errors = [];
    const uploadedNames = [];
    try {
      for (let index = 0; index < files.length; index += 1) {
        try {
          const result = await uploadOne(files[index], index);
          succeeded += 1;
          uploadedNames.push(files[index].name);
          if (result.indexed === false) notIndexed += 1;
        } catch (err) {
          errors.push(err.message || `${files[index].name}: upload failed.`);
        }
      }
      const summary = `${succeeded} of ${files.length} file(s) uploaded successfully.`;
      if (errors.length) {
        setStatus(`${summary}\n${errors.join("\n")}`);
      } else if (succeeded === files.length) {
        setStatus("");
        setUploadSuccess({
          files: uploadedNames,
          indexed: notIndexed === 0,
          message: notIndexed
            ? "Your files were saved, but text indexing needs attention. The administrator may need to check indexing support."
            : "Your academic material has been uploaded and sent for indexing successfully."
        });
      }

      if (succeeded === files.length) {
        setFiles([]);
        const input = document.getElementById("admin-files-input");
        if (input) input.value = "";
      }
    } catch (err) {
      setStatus(err.message || "Upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function statusLabel(row) {
    if (row.status === "approved" && row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) return "Expired";
    return row.status || "No request";
  }

  return (
    <div className="backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(event) => event.stopPropagation()}>
        <button className="close" onClick={onClose}><X /></button>
        <div className="eyebrow dark">VIMAL HUB · CONTENT MANAGEMENT</div>
        <h2>Upload access & administration</h2>
        <p>Students must request permission. An administrator reviews each request. Approved upload permission automatically expires after 10 days.</p>

        {!session?.access_token ? (
          <div className="notice">
            Sign in with your student email to request upload access.
            <button type="button" className="inline-upgrade" onClick={onSignIn}>Student sign in</button>
          </div>
        ) : (
          <>
            <div className="notice">
              Signed in as <b>{session.user?.email || "your account"}</b>.
              {loadingAccess ? " Checking upload permission…" : ` Upload status: ${statusLabel(request || {})}.`}
              <button
                type="button"
                className="inline-upgrade"
                onClick={loadAccess}
                disabled={loadingAccess || requestBusy}
                style={{ marginLeft: 10 }}
              >
                {loadingAccess ? "Refreshing…" : "Refresh access"}
              </button>
            </div>

            {loadingAccess ? (
              <div className="notice">Checking your permission status…</div>
            ) : permissionActive ? (
              <div className="notice">
                <b>Upload access approved.</b> Permission expires on{" "}
                {new Date(request.expires_at).toLocaleString("en-IN")}.
              </div>
            ) : request?.status === "pending" ? (
              <div className="notice">Your request is pending administrator review. You can upload after it is approved.</div>
            ) : (
              <div className="notice">
                {request?.status === "rejected"
                  ? "Your previous request was rejected. You may submit a new request."
                  : request?.status === "approved"
                  ? "Your 10-day upload permission has expired. Request access again."
                  : "You do not have upload permission yet. Submit a request to the administrator."}
                <button type="button" className="inline-upgrade" onClick={requestUploadAccess} disabled={requestBusy}>
                  {requestBusy ? "Submitting…" : "Request upload access"}
                </button>
              </div>
            )}

            {permissionActive && (
              <form onSubmit={submit}>
                <h3>Upload academic resources</h3>
                <p>Each file can be up to 30 MB. Supported formats: PDF, DOCX, PPTX, XLSX, CSV, TXT and RTF.</p>
                <label>Resource title
                  <input name="title" value={f.title} onChange={upd} required placeholder="Data Structures — Unit 4" />
                </label>
                <div className="adminrow">
                  <label>Department
                    <select name="department" value={f.department} onChange={upd}>
                      {departments.map((item) => <option key={item}>{item}</option>)}
                    </select>
                  </label>
                  <label>Year
                    <select name="year" value={f.year} onChange={upd}>
                      {[1, 2, 3, 4].map((item) => <option key={item}>{item}</option>)}
                    </select>
                  </label>
                  <label>Semester
                    <select name="semester" value={f.semester} onChange={upd}>
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((item) => <option key={item}>{item}</option>)}
                    </select>
                  </label>
                  <label>Unit
                    <select name="unit" value={f.unit} onChange={upd}>
                      <option value="">No unit</option>
                      {[1, 2, 3, 4, 5].map((item) => <option key={item}>{item}</option>)}
                    </select>
                  </label>
                </div>
                <label>Course / Subject name
                  <input name="subject" value={f.subject} onChange={upd} required placeholder="e.g. Operating Systems" />
                </label>
                <label>Subject code
                  <input name="subjectCode" value={f.subjectCode} onChange={upd} required placeholder="e.g. CS3451" />
                </label>
                <label>What are you uploading?
                  <select name="resourceType" value={f.resourceType} onChange={upd}>
                    <option value="Study materials">Notes / Study Materials</option>
                    <option value="CIE question papers">CIE Question Paper</option>
                    <option value="Semester question papers">Previous Year Question Paper</option>
                    <option value="Lab practical questions">Lab Practical Questions</option>
                    <option value="Lab manuals">Lab Manual</option>
                  </select>
                </label>
                <label className="drop" style={{
                  display: "block", padding: 18, border: "2px dashed #7aa6d8",
                  borderRadius: 14, textAlign: "center", cursor: "pointer",
                  background: "rgba(30,110,190,.07)"
                }}>
                  <UploadCloud size={30} />
                  <b style={{ display: "block", margin: "8px 0" }}>
                    {files.length ? `${files.length} file(s) selected` : "Select PDF or academic files"}
                  </b>
                  <small style={{ display: "block", marginBottom: 10 }}>
                    PDF, DOCX, PPTX, XLSX, CSV, TXT, RTF · 30 MB each
                  </small>
                  <input
                    id="admin-files-input"
                    type="file"
                    multiple
                    accept=".pdf,.docx,.pptx,.xlsx,.csv,.txt,.rtf,application/pdf"
                    onChange={chooseFiles}
                    disabled={busy}
                    style={{ display: "block", width: "100%", maxWidth: 340, margin: "0 auto", cursor: "pointer" }}
                  />
                </label>
                {files.length > 0 && (
                  <div className="notice" aria-live="polite">
                    {files.map((file) => <div key={`${file.name}-${file.size}`}>{file.name} · {(file.size / (1024 * 1024)).toFixed(2)} MB</div>)}
                  </div>
                )}
                <button className="searchbtn full" disabled={busy || !permissionActive}>
                  {busy ? "Uploading and indexing…" : "Upload & index resources"}
                </button>
              </form>
            )}

            {isAdmin && (
              <section style={{ marginTop: 24, paddingTop: 18, borderTop: "1px solid rgba(100,120,150,.3)" }}>
                <div className="eyebrow dark">ADMINISTRATOR ONLY</div>
                <h3>Upload access requests</h3>
                <p>Approve or reject student requests. Approval lasts 10 days from the review time.</p>
                {loadingRequests ? <div className="notice">Loading requests…</div> :
                  requests.length === 0 ? <div className="notice">There are no upload access requests yet.</div> :
                  requests.map((row) => (
                    <article key={row.id} style={{
                      padding: 13, margin: "10px 0", border: "1px solid rgba(100,120,150,.35)",
                      borderRadius: 10, background: "rgba(100,120,150,.06)"
                    }}>
                      <b>{row.email || row.user_id}</b>
                      <div style={{ margin: "5px 0", fontSize: 13 }}>Status: <b>{statusLabel(row)}</b></div>
                      <small>
                        Requested: {row.requested_at ? new Date(row.requested_at).toLocaleString("en-IN") : "Unknown"}
                        {row.expires_at ? ` · Expires: ${new Date(row.expires_at).toLocaleString("en-IN")}` : ""}
                      </small>
                      {row.status === "pending" && (
                        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                          <button type="button" className="searchbtn" disabled={requestBusy}
                            onClick={() => reviewRequest(row.id, "approve")}>Approve · 10 days</button>
                          <button type="button" className="text-button" disabled={requestBusy}
                            onClick={() => reviewRequest(row.id, "reject")}>Reject</button>
                        </div>
                      )}
                    </article>
                  ))}
                <button type="button" className="text-button" disabled={loadingRequests} onClick={loadAdminRequests}>Refresh requests</button>
              </section>
            )}
          </>
        )}

        {status && <div className="notice" role="status" style={{ whiteSpace: "pre-line", marginTop: 12 }}>{status}</div>}
      </div>

      {uploadSuccess && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="upload-success-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setUploadSuccess(null);
          }}
          style={{
            position: "fixed", inset: 0, zIndex: 10000,
            display: "grid", placeItems: "center", padding: 18,
            background: "rgba(3, 12, 30, .78)", backdropFilter: "blur(8px)"
          }}
        >
          <div style={{
            width: "min(100%, 440px)", padding: 28, borderRadius: 22,
            textAlign: "center", color: "#f7fbff",
            background: "linear-gradient(145deg,#08264b,#123d65 60%,#174b58)",
            border: "1px solid rgba(147,220,255,.55)",
            boxShadow: "0 24px 80px rgba(0,0,0,.45)"
          }}>
            <div style={{ fontSize: 46, lineHeight: 1, marginBottom: 12 }}>🎄</div>
            <div style={{
              width: 66, height: 66, margin: "0 auto 14px",
              display: "grid", placeItems: "center", borderRadius: "50%",
              color: "#fff", background: "#159b68",
              boxShadow: "0 0 0 8px rgba(21,155,104,.16)"
            }}>
              <CheckCircle2 size={38} />
            </div>
            <h2 id="upload-success-title" style={{ margin: "8px 0", fontSize: 25 }}>
              Upload Successful!
            </h2>
            <p style={{ color: "#d5e9f8", lineHeight: 1.6 }}>
              {uploadSuccess.message}
            </p>
            <div style={{
              margin: "16px 0", padding: 12, borderRadius: 12,
              textAlign: "left", background: "rgba(255,255,255,.08)",
              maxHeight: 130, overflowY: "auto"
            }}>
              {uploadSuccess.files.map((name) => (
                <div key={name} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0", fontSize: 13 }}>
                  <FileText size={16} /> <span style={{ overflowWrap: "anywhere" }}>{name}</span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setUploadSuccess(null)}
              style={{
                width: "100%", padding: "12px 18px", border: 0,
                borderRadius: 12, cursor: "pointer", fontWeight: 800,
                color: "#08233e", background: "linear-gradient(90deg,#b9f4ff,#f6dc91)"
              }}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/*
 * Multi PDF Viewer
 * Uses the authenticated /api/search endpoint and existing filters.
 * A true no-download policy also requires private storage and server-side streaming.
 */

function DocumentPreview({ document }) {
  const [content, setContent] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const extension = String(
    document.original_filename || document.title || ""
  ).split(".").pop().toLowerCase();

  useEffect(() => {
    let active = true;

    async function loadDocument() {
      setLoading(true);
      setError("");
      setContent(null);

      try {
        if (!document.fileUrl) {
          throw new Error("Secure document URL is unavailable.");
        }

        const response = await fetch(document.fileUrl);
        if (!response.ok) {
          throw new Error("Could not retrieve this document.");
        }

        const buffer = await response.arrayBuffer();

        if (!active) return;

        if (["pptx"].includes(extension)) {
          const zip = await JSZip.loadAsync(buffer);
          const slideFiles = Object.keys(zip.files)
            .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
            .sort((a, b) => {
              const na = Number(a.match(/slide(\d+)/)[1]);
              const nb = Number(b.match(/slide(\d+)/)[1]);
              return na - nb;
            });

          const slides = [];

          for (const name of slideFiles) {
            const xml = await zip.files[name].async("text");
            const parsed = new DOMParser().parseFromString(
              xml,
              "application/xml"
            );

            const paragraphs = Array.from(
              parsed.getElementsByTagName("a:p")
            ).map(p =>
              Array.from(p.getElementsByTagName("a:t"))
                .map(t => t.textContent)
                .join("")
            ).filter(Boolean);

            slides.push(paragraphs);
          }

          if (active) setContent({ type: "slides", data: slides });
        }

        else if (extension === "docx") {
          const result = await mammoth.extractRawText({
            arrayBuffer: buffer
          });

          if (active) {
            setContent({ type: "text", data: result.value });
          }
        }

        else if (["xlsx", "xls", "csv"].includes(extension)) {
          const workbook = XLSX.read(buffer, {
            type: "array",
            cellDates: true
          });

          const sheets = workbook.SheetNames.map(name => ({
            name,
            rows: XLSX.utils.sheet_to_json(
              workbook.Sheets[name],
              {
                header: 1,
                defval: "",
                raw: false
              }
            ).slice(0, 200)
          }));

          if (active) setContent({ type: "sheets", data: sheets });
        }

        else if (["txt", "rtf"].includes(extension)) {
          let text = new TextDecoder("utf-8").decode(buffer);

          if (extension === "rtf") {
            text = text
              .replace(/\\par[d]?/g, "\n")
              .replace(/\\'[0-9a-f]{2}/gi, "")
              .replace(/\\[a-z]+-?\d* ?/gi, "")
              .replace(/[{}]/g, "");
          }

          if (active) setContent({ type: "text", data: text });
        }

        else if (extension === "pdf") {
          if (active) setContent({ type: "pdf", data: document.fileUrl });
        }

        else {
          throw new Error(
            "This format is not yet supported by the document viewer."
          );
        }
      } catch (err) {
        if (active) setError(err.message || "Document preview failed.");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadDocument();

    return () => {
      active = false;
    };
  }, [document.fileUrl, document.original_filename, document.title, extension]);

  if (loading) {
    return <div style={{ padding: 25, color: "#b8dcf5" }}>Loading document preview…</div>;
  }

  if (error) {
    return <div style={{ padding: 25, color: "#ffbd9f" }}>{error}</div>;
  }

  if (!content) return null;

  const panelStyle = {
    background: "#fff",
    color: "#182333",
    padding: 20,
    minHeight: 300,
    overflow: "auto"
  };

  if (content.type === "pdf") {
    return (
      <iframe
        title={document.title}
        src={`${content.data}#toolbar=0&navpanes=0`}
        style={{ width: "100%", height: "70vh", border: 0 }}
      />
    );
  }

  if (content.type === "text") {
    return (
      <pre style={{
        ...panelStyle,
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        fontFamily: "Arial, sans-serif",
        lineHeight: 1.7
      }}>
        {content.data || "No readable text found."}
      </pre>
    );
  }

  if (content.type === "slides") {
    return (
      <div style={{ ...panelStyle, display: "grid", gap: 16 }}>
        {content.data.map((slide, index) => (
          <section key={index} style={{
            border: "1px solid #ccd5df",
            borderRadius: 10,
            padding: 20,
            minHeight: 160,
            background: "#f8fbff"
          }}>
            <h3>Slide {index + 1}</h3>
            {slide.length ? slide.map((line, i) => (
              <p key={i} style={{ lineHeight: 1.6 }}>{line}</p>
            )) : <p>No readable text on this slide.</p>}
          </section>
        ))}
      </div>
    );
  }

  if (content.type === "sheets") {
    return (
      <div style={{ ...panelStyle, display: "grid", gap: 24 }}>
        {content.data.map((sheet, index) => (
          <section key={index}>
            <h3>{sheet.name}</h3>
            <div style={{ overflowX: "auto" }}>
              <table style={{
                borderCollapse: "collapse",
                width: "100%",
                fontSize: 13
              }}>
                <tbody>
                  {sheet.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => {
                        const Tag = rowIndex === 0 ? "th" : "td";
                        return (
                          <Tag key={cellIndex} style={{
                            border: "1px solid #ccd5df",
                            padding: 8,
                            textAlign: "left",
                            minWidth: 90
                          }}>
                            {String(cell)}
                          </Tag>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sheet.rows.length >= 200 && (
              <p>Preview limited to the first 200 rows.</p>
            )}
          </section>
        ))}
      </div>
    );
  }

  return null;
}

function MultiPdfViewer({
  session, department, setDepartment, year, setYear,
  semester, setSemester, type, setType, onBack, onSignIn
}) {
  const [term, setTerm] = useState("");
  const [matches, setMatches] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [maximizedId, setMaximizedId] = useState(null);

  async function findDocuments(e) {
    e?.preventDefault();

    if (term.trim().length < 2) {
      setMessage("Enter at least two characters to search.");
      return;
    }

    if (!session?.access_token) {
      setMessage("Please sign in to search.");
      return;
    }

    setBusy(true);
    setMessage("");

    const params = new URLSearchParams({
      q: term.trim(),
      department,
      year,
      semester
    });

    if (type !== "All resources") params.set("type", type);

    try {
      const response = await fetch(`/api/search?${params}`, {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      const data = await response.json();

      if (response.status === 402) {
        setMatches([]);
        setMessage(data.error || "Your free searches are finished.");
        return;
      }

      if (!response.ok) {
        throw new Error(data.error || "Search failed.");
      }

      const normalized = (data.results || []).map(item => ({
        ...item,
        id: item.resource_id || item.id,
        page: item.page_number || item.page || 1,
        year: item.academic_year || item.year,
        excerpt: item.page_text || item.excerpt || "",
        resourceType: item.resource_type || item.resourceType,
        fileUrl: item.fileUrl || item.pdfUrl || null,
        original_filename: item.original_filename || item.title || ""
      }));

      setMatches(normalized);

      if (!normalized.length) {
        setMessage("No matching resources found.");
      }
    } catch (err) {
      setMessage(err.message || "Search failed.");
    } finally {
      setBusy(false);
    }
  }

  function addDocument(result) {
    if (!result.fileUrl) {
      setMessage(
        "Secure file URL is missing. Please check the search API."
      );
      return;
    }

    const key = `${result.id}-${result.fileUrl}`;

    const existing = documents.find(doc => doc.key === key);

    if (existing) {
      setActiveId(key);
      return;
    }

    const next = { ...result, key };

    setDocuments(current => [...current, next]);
    setActiveId(key);
    setMaximizedId(null);
    setMessage("");
  }

  function removeDocument(key) {
    setDocuments(current => current.filter(doc => doc.key !== key));

    if (activeId === key) {
      const remaining = documents.filter(doc => doc.key !== key);
      setActiveId(remaining.at(-1)?.key || null);
    }

    if (maximizedId === key) setMaximizedId(null);
  }

  const visibleDocs = maximizedId
    ? documents.filter(doc => doc.key === maximizedId)
    : documents;

  const fieldStyle = {
    width: "100%",
    minWidth: 0,
    padding: "12px 13px",
    borderRadius: 10,
    border: "1px solid rgba(40,174,255,.42)",
    background: "#061b3b",
    color: "#eef8ff"
  };

  const actionStyle = {
    border: "1px solid rgba(0,205,255,.55)",
    borderRadius: 10,
    background: "linear-gradient(135deg,#0755a8,#06316b)",
    color: "#fff",
    padding: "10px 14px",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    fontWeight: 700
  };

  return (
    <section style={{
      maxWidth: 1450,
      margin: "24px auto",
      padding: "clamp(14px,2vw,26px)",
      color: "#eef8ff"
    }}>
      <button type="button" onClick={onBack} style={actionStyle}>
        <ArrowLeft size={17} /> Back to Home
      </button>

      <h1>VIMAL HUB · Multi-Format Document Viewer</h1>
      <p>Search and read your academic documents.</p>

      {!session ? (
        <div style={{ padding: 25, background: "#061d40" }}>
          <h2>Student sign-in required</h2>
          <button onClick={onSignIn} style={actionStyle}>
            Student sign in
          </button>
        </div>
      ) : (
        <>
          <form onSubmit={findDocuments} style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))",
            gap: 12,
            padding: 16,
            borderRadius: 16,
            background: "#061a38"
          }}>
            <input
              value={term}
              onChange={e => setTerm(e.target.value)}
              placeholder="Search academic content"
              style={fieldStyle}
            />

            <select value={department} onChange={e => setDepartment(e.target.value)} style={fieldStyle}>
              {departments.map(item => <option key={item}>{item}</option>)}
            </select>

            <select value={year} onChange={e => {
              setYear(e.target.value);
              setSemester(String(sems[e.target.value][0]));
            }} style={fieldStyle}>
              {[1, 2, 3, 4].map(item => <option key={item} value={item}>Year {item}</option>)}
            </select>

            <select value={semester} onChange={e => setSemester(e.target.value)} style={fieldStyle}>
              {sems[year].map(item => <option key={item} value={item}>Semester {item}</option>)}
            </select>

            <select value={type} onChange={e => setType(e.target.value)} style={fieldStyle}>
              {resourceTypes.map(item => <option key={item}>{item}</option>)}
            </select>

            <button type="submit" disabled={busy} style={actionStyle}>
              <Search size={17} /> {busy ? "Searching…" : "Search"}
            </button>
          </form>

          {message && (
            <div role="status" style={{
              marginTop: 12,
              padding: 12,
              background: "#583b16",
              borderRadius: 10,
              whiteSpace: "pre-wrap"
            }}>
              {message}
            </div>
          )}

          {matches.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <h3>Search results · {matches.length}</h3>

              <div style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))",
                gap: 10
              }}>
                {matches.map((item, index) => {
                  const ext = item.original_filename.split(".").pop().toUpperCase();

                  return (
                    <article key={`${item.id}-${index}`} style={{
                      border: "1px solid #24557c",
                      borderRadius: 12,
                      padding: 14,
                      background: "#061b35"
                    }}>
                      <b>{item.title}</b>
                      <p>{item.department} · Year {item.year} · Semester {item.semester}</p>
                      <p>{item.excerpt}</p>
                      <small>Format: {ext}</small>
                      <br />
                      <button type="button" style={actionStyle} onClick={() => addDocument(item)}>
                        <Plus size={16} /> Add to viewer
                      </button>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          <h2 style={{ marginTop: 25 }}>Open documents ({documents.length})</h2>

          {documents.length > 0 && (
            <div style={{
              display: "flex",
              gap: 8,
              overflowX: "auto",
              padding: 10
            }}>
              {documents.map(doc => (
                <button
                  key={doc.key}
                  onClick={() => {
                    setActiveId(doc.key);
                    setMaximizedId(null);
                  }}
                  style={{
                    ...actionStyle,
                    background: activeId === doc.key ? "#087fc5" : "#09264b"
                  }}
                >
                  {doc.title}
                  <span onClick={e => {
                    e.stopPropagation();
                    removeDocument(doc.key);
                  }}> × </span>
                </button>
              ))}
            </div>
          )}

          {documents.length === 0 ? (
            <p>No documents open. Add a search result to begin.</p>
          ) : (
            <div style={{
              display: "grid",
              gridTemplateColumns: maximizedId
                ? "1fr"
                : "repeat(auto-fit,minmax(min(100%,440px),1fr))",
              gap: 12
            }}>
              {visibleDocs.map(doc => (
                <section key={doc.key} style={{
                  border: "1px solid #24557c",
                  borderRadius: 12,
                  overflow: "hidden",
                  background: "#06152b"
                }}>
                  <div style={{
                    padding: 12,
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 10,
                    background: "#09264b"
                  }}>
                    <b>{doc.title}</b>

                    <div>
                      <button style={actionStyle} onClick={() =>
                        setMaximizedId(maximizedId === doc.key ? null : doc.key)
                      }>
                        {maximizedId === doc.key ? "Restore" : "Maximize"}
                      </button>

                      <button style={actionStyle} onClick={() => removeDocument(doc.key)}>
                        Close
                      </button>
                    </div>
                  </div>

                  <DocumentPreview document={doc} />
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}


  function addDocument(result) {
    if (!result.pdfUrl) {
      setMessage("This result does not include a PDF viewing link. Ask the administrator to check its file URL.");
      return;
    }
    const key = `${result.id}-${result.page}-${result.pdfUrl}`;
    if (documents.some((doc) => doc.key === key)) {
      setActiveId(key);
      return;
    }
    setDocuments((current) => [...current, { ...result, key }]);
    setActiveId(key);
    setMaximizedId(null);
  }

  function removeDocument(key) {
    setDocuments((current) => current.filter((doc) => doc.key !== key));
    if (activeId === key) {
      const remaining = documents.filter((doc) => doc.key !== key);
      setActiveId(remaining.at(-1)?.key || null);
    }
    if (maximizedId === key) setMaximizedId(null);
  }

  const visibleDocs = maximizedId ? documents.filter((doc) => doc.key === maximizedId) : documents;
  const fieldStyle = {
    width: "100%", minWidth: 0, padding: "12px 13px", borderRadius: 10,
    border: "1px solid rgba(40,174,255,.42)", background: "#061b3b",
    color: "#eef8ff", outline: "none"
  };
  const actionStyle = {
    border: "1px solid rgba(0,205,255,.55)", borderRadius: 10,
    background: "linear-gradient(135deg,#0755a8,#06316b)", color: "#fff",
    padding: "10px 14px", cursor: "pointer", display: "inline-flex",
    alignItems: "center", justifyContent: "center", gap: 8, fontWeight: 700
  };

  return (
    <section style={{ maxWidth: 1450, margin: "24px auto", padding: "clamp(14px,2vw,26px)", color: "#eef8ff" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 14, marginBottom: 20 }}>
        <div>
          <button type="button" onClick={onBack} style={{ ...actionStyle, marginBottom: 14 }}><ArrowLeft size={17} /> Back to Home</button>
          <div style={{ color: "#00dfff", fontSize: 12, fontWeight: 800, letterSpacing: 2 }}>VIMAL HUB · STUDENT READING SPACE</div>
          <h1 style={{ margin: "7px 0 4px", fontSize: "clamp(25px,4vw,38px)" }}>Multi PDF Viewer</h1>
          <p style={{ margin: 0, color: "#a9c9e8" }}>Search your academic resources and open several documents side by side.</p>
        </div>
        <div style={{ padding: "10px 14px", border: "1px solid rgba(0,220,255,.45)", borderRadius: 12,
          background: "rgba(0,110,200,.13)", color: "#8feaff", display: "flex", gap: 9, alignItems: "center" }}>
          <Columns2 size={20} /> {documents.length} document{documents.length === 1 ? "" : "s"} open
        </div>
      </div>

      {!session ? (
        <div style={{ padding: 28, borderRadius: 16, border: "1px solid #087fc5", background: "#061d40", textAlign: "center" }}>
          <Files size={42} color="#00dfff" /><h2>Student sign-in required</h2>
          <p style={{ color: "#b5cce5" }}>Sign in to search and read your college PDFs.</p>
          <button type="button" style={actionStyle} onClick={onSignIn}>Student sign in</button>
        </div>
      ) : (
        <>
          <form onSubmit={findDocuments} style={{
            display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))",
            gap: 12, padding: 16, borderRadius: 16, border: "1px solid rgba(0,190,255,.5)",
            background: "#061a38", boxShadow: "0 0 22px rgba(0,132,255,.13)"
          }}>
            <label style={{ color: "#9fdcff", fontSize: 11, fontWeight: 800 }}>SEARCH CONTENT
              <input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Search a topic or PDF…"
                style={{ ...fieldStyle, marginTop: 7 }} />
            </label>
            <label style={{ color: "#9fdcff", fontSize: 11, fontWeight: 800 }}>DEPARTMENT
              <select value={department} onChange={(event) => setDepartment(event.target.value)} style={{ ...fieldStyle, marginTop: 7 }}>
                {departments.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label style={{ color: "#9fdcff", fontSize: 11, fontWeight: 800 }}>YEAR
              <select value={year} onChange={(event) => { setYear(event.target.value); setSemester(String(sems[event.target.value][0])); }}
                style={{ ...fieldStyle, marginTop: 7 }}>
                {[1, 2, 3, 4].map((item) => <option key={item} value={item}>Year {item}</option>)}
              </select>
            </label>
            <label style={{ color: "#9fdcff", fontSize: 11, fontWeight: 800 }}>SEMESTER
              <select value={semester} onChange={(event) => setSemester(event.target.value)} style={{ ...fieldStyle, marginTop: 7 }}>
                {sems[year].map((item) => <option key={item} value={item}>Semester {item}</option>)}
              </select>
            </label>
            <label style={{ color: "#9fdcff", fontSize: 11, fontWeight: 800 }}>RESOURCE TYPE
              <select value={type} onChange={(event) => setType(event.target.value)} style={{ ...fieldStyle, marginTop: 7 }}>
                {resourceTypes.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <button type="submit" disabled={busy} style={{ ...actionStyle, alignSelf: "end", minHeight: 44, opacity: busy ? .7 : 1 }}>
              <Search size={17} /> {busy ? "Searching…" : "Search PDFs"}
            </button>
          </form>

          {message && <div role="status" style={{ marginTop: 12, padding: 12, borderRadius: 10,
            background: "rgba(255,174,40,.12)", border: "1px solid #b77b23", color: "#ffe0a1" }}>{message}</div>}

          {matches.length > 0 && <div style={{ marginTop: 18 }}>
            <h3 style={{ marginBottom: 10 }}>Search results · {matches.length} matches</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 10 }}>
              {matches.map((item, index) => <article key={`${item.id}-${item.page}-${index}`} style={{
                border: "1px solid rgba(0,190,255,.32)", borderRadius: 12, padding: 13, background: "rgba(4,33,72,.92)"
              }}>
                <div style={{ color: "#6fe5ff", fontSize: 11, fontWeight: 800 }}>
                  {item.department} · YEAR {item.year} · SEM {item.semester} · PAGE {item.page}
                </div>
                <b style={{ display: "block", margin: "7px 0" }}>{item.title}</b>
                <p style={{ color: "#b4cce5", fontSize: 13, margin: "0 0 12px" }}>{item.excerpt}</p>
                <button type="button" style={actionStyle} onClick={() => addDocument(item)}><Plus size={16} /> Add to viewer</button>
              </article>)}
            </div>
          </div>}

          <div style={{ marginTop: 22, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 20 }}>Your open documents</h2>
            {maximizedId && <button type="button" style={actionStyle} onClick={() => setMaximizedId(null)}>Show all documents</button>}
          </div>

          {documents.length > 0 && <div style={{ display: "flex", gap: 7, overflowX: "auto", padding: "12px 0" }}>
            {documents.map((doc) => <div key={doc.key} style={{
              display: "flex", alignItems: "center", gap: 7, flex: "0 0 auto", borderRadius: 9,
              padding: "7px 9px", border: activeId === doc.key ? "1px solid #00dfff" : "1px solid #315477",
              background: activeId === doc.key ? "#084b80" : "#071b35"
            }}>
              <button type="button" onClick={() => { setActiveId(doc.key); setMaximizedId(null); }}
                style={{ border: 0, background: "transparent", color: "#effaff", cursor: "pointer", maxWidth: 180,
                  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{doc.title}</button>
              <button type="button" aria-label={`Close ${doc.title}`} onClick={() => removeDocument(doc.key)}
                style={{ border: 0, background: "transparent", color: "#9fc9e8", cursor: "pointer", padding: 2 }}><X size={15} /></button>
            </div>)}
          </div>}

          {documents.length === 0 ? (
            <div style={{ marginTop: 12, minHeight: 230, display: "grid", placeItems: "center", textAlign: "center",
              border: "1px dashed #2878a8", borderRadius: 16, background: "rgba(4,27,57,.65)", color: "#a9c9e8", padding: 24 }}>
              <div><Files size={42} color="#00dfff" /><h3 style={{ color: "#eef8ff" }}>No documents open yet</h3>
                <p>Search above, then select “Add to viewer” on each PDF you want to read.</p></div>
            </div>
          ) : (
            <div style={{ display: "grid",
              gridTemplateColumns: maximizedId ? "minmax(0,1fr)" : "repeat(auto-fit,minmax(min(100%,440px),1fr))",
              gap: 12, marginTop: 8 }}>
              {visibleDocs.map((doc) => <section key={doc.key} style={{
                minWidth: 0, borderRadius: 13, overflow: "hidden",
                border: activeId === doc.key ? "1px solid #00dfff" : "1px solid #24557c",
                background: "#06152b", boxShadow: "0 0 15px rgba(0,125,255,.12)"
              }}>
                <div style={{ minHeight: 48, padding: "8px 11px", display: "flex", alignItems: "center",
                  justifyContent: "space-between", gap: 8, background: "#09264b", borderBottom: "1px solid #174c76" }}>
                  <div style={{ minWidth: 0 }}>
                    <b style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{doc.title}</b>
                    <small style={{ color: "#8ebbdc" }}>{doc.subject || doc.resourceType || "Academic PDF"} · Page {doc.page}</small>
                  </div>
                  <div style={{ display: "flex", gap: 5, flex: "0 0 auto" }}>
                    <button type="button" title={maximizedId === doc.key ? "Restore" : "Maximize"}
                      onClick={() => setMaximizedId(maximizedId === doc.key ? null : doc.key)} style={{ ...actionStyle, padding: 8 }}>
                      {maximizedId === doc.key ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                    </button>
                    <button type="button" title="Close document" onClick={() => removeDocument(doc.key)}
                      style={{ ...actionStyle, padding: 8, background: "#51233b", borderColor: "#a74c70" }}><FileX2 size={16} /></button>
                  </div>
                </div>
                <iframe title={`PDF: ${doc.title}`} src={`${doc.pdfUrl}#page=${doc.page || 1}&toolbar=0&navpanes=0`}
                  style={{ display: "block", width: "100%", height: maximizedId === doc.key ? "78vh" : "62vh", border: 0, background: "#fff" }}
                  loading="lazy" />
              </section>)}
            </div>
          )}
          <p style={{ marginTop: 14, color: "#8eabc8", fontSize: 12 }}>
            Reading view: browser PDF controls may vary. Hiding the toolbar is not download protection;
            preventing direct file access requires private Supabase storage and a server-side viewing endpoint.
          </p>
        </>
      )}
    </section>
  );
}
