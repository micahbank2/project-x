import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId } from "@t3tools/contracts";
import { LEAD_ROLE } from "@t3tools/tasks-contracts/v1";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import {
  IssueService,
  ServerConfig,
  ThreadManagementService,
} from "../../../../apps/server/src/extensionApi.ts";
import { BotService } from "../bots/BotService.ts";
import { makeTickets } from "./Tickets.ts";

const PROJECT = ProjectId.make("shop");

const ticket = (key: string, login: string, createdAt: string, scope = "me/shop") => ({
  tracker: "github",
  host: "github.com",
  scope,
  key,
  displayKey: `#${key}`,
  title: `Ticket ${key}`,
  url: `https://github.com/${scope}/issues/${key}`,
  author: { login },
  createdAt,
});

it.effect("only the person's own new tickets go to the lead by themselves, and only once", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const stateDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "tickets-" });
    yield* TestClock.setTime(Date.parse("2026-12-27T12:00:00Z"));
    const open = [
      ticket("1", "me", "2026-12-26T09:00:00Z"),
      ticket("9", "me", "2026-12-28T09:00:00Z", "original/shop"),
    ];
    const sent: string[] = [];
    const tickets = yield* makeTickets.pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(ServerConfig, { stateDir } as never),
          Layer.succeed(BotService, {
            list: Effect.succeed([
              {
                projectId: PROJECT,
                threadId: "lead",
                agent: { name: "Shop", config: { role: LEAD_ROLE } },
              },
            ]),
          } as never),
          Layer.succeed(ThreadManagementService, {
            dispatch: ({ text }: { text: string }) => Effect.sync(() => void sent.push(text)),
          } as never),
          Layer.succeed(IssueService, {
            list: ({ involvement }: { involvement?: string }) =>
              Effect.succeed({
                viewers: involvement ? { "github.com": "me" } : {},
                trackers: [{ tracker: "github", configured: true }],
                entries: open.filter(({ author }) => !involvement || author.login === "me"),
                errors: [],
                scopes: [
                  { tracker: "github", scope: "original/shop" },
                  { tracker: "github", scope: "me/shop" },
                ],
              }),
          } as never),
        ),
      ),
    );

    yield* tickets.sweep;
    yield* tickets.pickUp(PROJECT, true);
    yield* tickets.sweep;
    assert.deepEqual(sent, []);

    open.push(
      ticket("2", "me", "2026-12-27T12:05:00Z"),
      ticket("3", "stranger", "2026-12-27T12:06:00Z"),
    );
    yield* tickets.sweep;
    yield* tickets.sweep;
    assert.lengthOf(sent, 1);
    assert.include(sent[0], "#2 ");
    assert.notInclude(sent[0], "#3 ");

    yield* tickets.give(PROJECT, "3");
    assert.include(sent[1], "somebody else (stranger)");
    assert.include(sent[1], "wait for their yes");
    const look = yield* tickets.look(PROJECT);
    assert.equal(look.repository, "me/shop");
    assert.deepEqual(
      look.tickets.map(({ key, from, given }) => [key, from, given]),
      [
        ["3", "stranger", true],
        ["2", null, true],
        ["1", null, false],
      ],
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
