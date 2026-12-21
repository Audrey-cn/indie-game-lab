# Contributing to Indie Game Lab

## First PR

第一根手指被系统取消，第二根接管后，迟到的旧事件不应让角色停下来。无需手机或美术资源制作。

Use Node.js and npm (tested on Node 26). The simulated joystick should stop on cancellation and stay responsive when a new finger takes over. Keep device observations separate from handler tests.

[#19 · Roomba Raid: test joystick handoff after pointer cancellation](https://github.com/Audrey-cn/indie-game-lab/issues/19) · [All open starter tasks](https://github.com/Audrey-cn/indie-game-lab/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)

From the repository root, run the existing tests before editing [projects/roomba-raid/tests/regression.test.mjs](projects/roomba-raid/tests/regression.test.mjs).

```sh
cd projects/roomba-raid
npm ci
node --test tests/regression.test.mjs
```

Check for a PR in progress, then add a focused test in a fork. Include the input, expected behavior, command and result in your PR. Use synthetic data and omit credentials and personal paths. English and Chinese are welcome.
