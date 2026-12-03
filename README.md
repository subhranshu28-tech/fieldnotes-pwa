# fieldnotes-pwa

Offline-first notes PWA with IndexedDB, a service worker, and last-write-wins sync

## About

# Fieldnotes PWA — offline-first notes with sync

A zero-dependency, portfolio-grade notes PWA. It writes to IndexedDB first, queues edits while offline, and reconciles with a tiny Node HTTP + SQLite API using deterministic last-write-wins conflict resolution.

## Problem

Note-taking apps often los

## Features

- Practical, runnable application or tool
- Well-structured and documented code
- Includes tests where applicable
- Real-world problem solving approach

## Tech Stack

Compatible with full-stack web, AI/data workflows, mobile apps, or systems/CLI tools.

## Quickstart

```bash
cd fieldnotes-pwa
# Follow project-specific setup and running instructions
```

## License

MIT

---

<div align="center">

<a href="https://github.com/subhranshu28-tech/fieldnotes-pwa">
  <img src="https://img.shields.io/badge/%E2%AD%90%20Star-fieldnotes-pwa-22d3ee?style=for-the-badge&logo=nodedotjs&logoColor=black" alt="Star fieldnotes-pwa"/>
</a>

</div>

<p align="center">
  <sub>⚡ Built as part of a portfolio of real-world projects across Full-Stack, AI/Data, Mobile, and Systems</sub>
</p>

## 🚀 How to Run

### Start the Application
npm start  # serves the PWA with IndexedDB and service worker

### Seed/Initialize Data
npm run simulate  # simulates offline/online sync scenarios

### Run Tests
npm test  # runs unit tests for sync and storage