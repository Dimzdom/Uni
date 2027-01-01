const REPO = 'https://github.com/Dimzdom/Uni'

export default function Privacy() {
  return (
    <>
      <header className="top">
        <a href="./" className="brand"><img src="./logo.png" alt="" />Uni</a>
        <nav><a href="./">Home</a><a href={REPO}>GitHub</a></nav>
      </header>
      <main className="doc">
        <h1>Privacy policy</h1>
        <p>Last updated 1 January 2027. This covers the Uni browser and this website.</p>
        <p>Uni has no account, no telemetry, no analytics and no servers of its own. The developer does not receive your browsing history, passwords or settings. Uni shows you this policy on first launch and connects to nothing until you accept it.</p>

        <h2>What stays on your PC</h2>
        <p>History, open tabs, settings, cookies, downloads and saved passwords are stored on your computer. Passwords are encrypted with Windows data protection for your account. You can clear browsing data under Settings, Browsing, and remove passwords under Settings, Passwords. Uninstalling offers to delete Uni’s data.</p>

        <h2>What Uni connects to</h2>
        <p>The services below receive your IP address and ordinary request details, as any website you visit would.</p>
        <table>
          <thead><tr><th>Service</th><th>What is sent, and when</th><th>How to stop it</th></tr></thead>
          <tbody>
            <tr><td>Websites you visit, and your search engine</td><td>The pages you ask for and what you search. Starting favorites load their icons from those sites.</td><td>Choose your search engine in Settings.</td></tr>
            <tr><td>Google suggestions</td><td>What you type in the address bar, as you type it.</td><td>Turn off Search suggestions.</td></tr>
            <tr><td>Filter list publishers: EasyList, Fanboy, uBlock Origin on GitHub, Peter Lowe’s list</td><td>A request for their block lists, every few days.</td><td>Turn off Block ads and trackers.</td></tr>
            <tr><td>GitHub, for updates</td><td>A check for a newer version after starting and every six hours.</td><td>Turn off Update automatically.</td></tr>
            <tr><td>GitHub, for mods</td><td>Requests for the mod list, pictures and files.</td><td>Don’t open the Marketplace.</td></tr>
            <tr><td>Chrome Web Store</td><td>The extension you choose to install.</td><td>Don’t install extensions.</td></tr>
            <tr><td>Microsoft</td><td>Uni runs on Microsoft Edge WebView2, which may send diagnostic data according to your Windows settings. Microsoft Defender SmartScreen checks addresses and download details with Microsoft to warn about dangers.</td><td>See Windows diagnostic settings. SmartScreen is on and Uni has no switch for it.</td></tr>
          </tbody>
        </table>
        <p>Their own policies apply: <a href="https://policies.google.com/privacy">Google</a>, <a href="https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement">GitHub</a>, <a href="https://privacy.microsoft.com/privacystatement">Microsoft</a>.</p>

        <h2>Publishing and reporting mods</h2>
        <p>This happens only when you choose it, through a GitHub issue that you submit yourself. Publishing makes your chosen username, your GitHub account name, your mod and a one-way code made from your PC’s Windows installation ID public. The code lets the marketplace stop one PC from publishing under several names. A report is public under your GitHub account. To have something removed, open an issue on <a href="https://github.com/Dimzdom/Uni-Mods/issues">Uni-Mods</a>.</p>

        <h2>Extensions and mods</h2>
        <p>Extensions and mods are made by other people. They can read or change the websites you visit, and extensions can send data elsewhere. Their authors’ policies apply.</p>

        <h2>This website</h2>
        <p>It sets no cookies and has no analytics. It is hosted on GitHub Pages, and GitHub records visitors’ IP addresses for security.</p>

        <h2>Questions</h2>
        <p>Open an issue on <a href={`${REPO}/issues`}>GitHub</a>. Changes to this policy are recorded in the repository’s history.</p>
      </main>
      <footer><a href="./">Back to Uni</a></footer>
    </>
  )
}
