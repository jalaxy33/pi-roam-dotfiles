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

3. (Optional) Create a shortcut symlink (personal preference):

   ```sh
   ln -s $HOME/.config/pi $HOME/.pi-roam
   ```

Provider API keys are referenced through environment variables (`DEEPSEEK_API_KEY`, `CLIPROXYAPI_API_KEY`), not stored in this repository.
