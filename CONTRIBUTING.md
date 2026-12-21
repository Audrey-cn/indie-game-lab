# Contributing to Indie Game Lab

## Playtest

[分享试玩体验 · Player feedback](https://github.com/Audrey-cn/indie-game-lab/issues/new?template=playtest.yml)

Play once before reading tips. Pick a single moment you remember, even if everything went well. Tell us what you tried, expected and observed. No code, recording or save file needed. Use a separate report for each game. Search existing issues first and add details to a match.

先玩一轮，再选一个瞬间。月面采集站可以谈返航判断，半夜扫地机可以谈松手后的移动，魔女猫球可以谈转向时的镜头。也欢迎记录一次特别顺手的操作。遇到不适请停止试玩，无需重现。请勿上传个人信息或存档。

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
