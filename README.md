# Task Dashboard

<p align="center">
  <img src="icon.png" width="128" alt="Task Dashboard Icon" />
</p>

Logseq plugin for managing project task outlines, automated timestamped audit logs per project, live summary table, and mindmap visualization.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/bdbotond)

## Features

- **Master Tasks Page**: Creates a central workspace (`Projects & Tasks`) with project splits, active milestones, and embedded live dashboard.
- **Multi-Project Linking**: Annotates tasks with your existing project pages (`[[Project A]]`, `[[Project B]]`).
- **Automated Project Logs**: Every project page receives an automated `## Project Log` section recording when tasks are added and when they are completed (`TODO` -> `DONE`) with timestamps.
- **Quick Task Capture**: Modal dialog (`Mod+Shift+T` or toolbar button) to pick project, input task description, set native status (`TODO`, `DOING`, `NOW`, `LATER`, `WAITING`), and pick scheduled dates.
- **Vertical Stacked Dashboard**:
  - Top: Live summary table with status badges, scheduled dates, created and completed timestamps, search and status filters, and jump-to-block actions.
  - Middle: Live visual mindmap partitioned by `Project -> Active Tasks vs Completed & Past`.
  - Bottom: Interactive Gantt Chart with curved dependency arrows, topological sorting, and overdue/late tracking.
- **Bi-Directional Task Dependencies**:
  - Link prerequisite tasks (`Depends On`) and retroactive/past dependencies (`Blocks / Predecessor For`).
  - Interactive `🔗` badge to open the Live Dependency Editor from Summary Table, Gantt Chart, or macro blocks.
- **Interactive Mindmap Mode**: Fullscreen/modal interactive SVG view with zoom, pan, and collapsible tree nodes.
- **Live Sync & Reload**: Auto-refreshes when tasks change in Logseq outline (`DB.onChanged`), plus manual Refresh button.

## Installation in Logseq

### From Logseq Marketplace (Recommended)
1. Open **Logseq** > **Plugins** (`...` menu > `Plugins`) > **Marketplace**.
2. Search for **Task Dashboard** and click **Install**.

### Manual / Developer Installation
1. Clone this repository and build it:
   ```bash
   npm install
   npm run build
   ```
2. Open **Logseq** > **Settings** (`...` menu in top right > `Settings`) > **Advanced**, and enable **Developer mode**.
3. Open **Plugins** (`...` menu > `Plugins`) and switch to the **Installed** tab.
4. Click **Load unpacked plugin** and select the cloned repository directory.

## Usage & Commands

### 1. Initialize Master Tasks Page
- Command Palette (`Ctrl+K` or `Cmd+K`): Type `Project Flow: Initialize Master Projects & Tasks Page`.
- Creates `[[Projects & Tasks]]` with project sections and the live dashboard renderer.

### 2. Quick Task Capture
- Shortcut: `Ctrl+Shift+T` (or `Cmd+Shift+T`).
- Toolbar: Click the `+` button in the top toolbar.
- Select your existing project (or enter a new project name), type task title, status, and scheduled date.
- Automatically inserts task into outline and appends to the project's `## Project Log`.

### 3. Automatic Status Logging
- Check off any task block (marking it `DONE`) directly in Logseq.
- The background task watcher updates the block's `completed-at` property and logs a completion entry with timestamp into that project's `## Project Log`.

### 4. Live Dashboard, Mindmap & Gantt
- **In-Page Macro**: Type `/Project Dashboard` in any block to insert `{{renderer :project-dashboard}}`.
- Shows the Summary Table, Project Mindmap, and Gantt Chart stacked vertically.
- Click **Refresh** to reload tasks, or **Modal View** for fullscreen interactive view.

## Development

```bash
# Typecheck
npm run typecheck

# Production build
npm run build
```
