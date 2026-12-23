# pi-roam-dotfiles

Personal Pi Roam configuration tracked in Git: server settings, model providers, and local plugins.

## Usage

1. (Optional) Backup existing config folder:

   ```sh
   mv $HOME/.config/pi $HOME/.config/pi.bak
   ```

2. Clone remote configs to `$HOME/.config/pi`:

   ```sh
   git clone https://github.com/jalaxy33/pi-roam-dotfiles $HOME/.config/pi
   ```

   <details><summary>Easier clone for CN user</summary>

   ```sh
   git clone https://gh-proxy.org/https://github.com/jalaxy33/pi-roam-dotfiles $HOME/.config/pi
   ```

   </details>

3. Install [Web tools](server/default/plugins/web/README.md) before starting Pi Roam:

   ```sh
   npm --prefix "$HOME/.config/pi/server/default/plugins/web" install \
     --omit=dev --legacy-peer-deps --ignore-scripts --no-package-lock
   ```

   Search defaults to Firecrawl (`FIRECRAWL_API_KEY`), page reading to Local. In **Global settings → Agent tools → Web tools → Providers**, choose the services independently. AnySearch and Jina Reader work without keys. On fake-IP networks, choose a hosted page reader. Local PDF extraction needs Poppler's `pdftotext`.

4. (Optional) Create a shortcut symlink (personal preference):

   ```sh
   ln -s $HOME/.config/pi $HOME/.pi-roam
   ```

Provider API keys are referenced through environment variables (`DEEPSEEK_API_KEY`, `CLIPROXYAPI_API_KEY`), not stored in this repository.
