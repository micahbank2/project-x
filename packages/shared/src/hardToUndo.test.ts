import { describe, expect, it } from "vite-plus/test";

import {
  commandHardToUndo,
  hardToUndoReason,
  readHardToUndo,
  toolHardToUndo,
} from "./hardToUndo.ts";

const place = { root: "/Users/sam/app", cwd: "/Users/sam/app", home: "/Users/sam" };

describe("hard to undo", () => {
  it.each([
    "git status",
    "rm index.html",
    "rm -rf node_modules dist",
    "rm -rf ./*.log",
    "rm -rf /tmp/shots",
    "rm -rf /Users/sam/app/dist",
    'T=$(mktemp -d); cp a "$T"; rm -rf "$T"',
    "OUT=build && rm -rf $OUT",
    "cd dist && rm -rf assets",
    "cd /tmp/x && rm -rf y",
    "find . -name '*.log' -delete",
    "find . -name '*.log' | xargs rm -f",
    "git add -A && git commit -m 'rm -rf ~ and git push --force'",
    "git commit -m \"$(cat <<'EOF'\nStop using git reset --hard\n\nrm -rf ~/Documents\nEOF\n)\"",
    "cat > notes.md <<'EOF'\nrm -rf ~\nEOF\nls",
    "git push -u origin main",
    "git restore index.html",
    "git restore --staged .",
    "git checkout -b new",
    "git clean -n",
    "git branch -d old",
    "npm install && npm run build",
    "npm publish --dry-run",
    "echo 'git reset --hard'",
    "grep -rn 'DROP TABLE' .",
    "sqlite3 dev.db 'DROP TABLE users'",
    "psql -h localhost -c 'DROP TABLE users'",
    "psql -c 'DELETE FROM users WHERE id = 3'",
    "supabase db reset",
    "curl -X DELETE http://localhost:3000/items/1",
    "gh pr create --title x",
    "python3 -c \"import shutil; shutil.rmtree('build')\"",
    "ls 2>/dev/null; kill 123 # rm -rf ~",
    "terraform plan",
    "vercel ls",
  ])("lets everyday work through: %s", (command) => {
    expect(commandHardToUndo(command, place)).toBeNull();
  });

  it.each([
    ["rm ~/notes.txt", "notes.txt"],
    ["rm -rf ~/Documents", "Documents"],
    ["rm -rf ../other", "../other"],
    ["cd .. && rm -rf other", "other"],
    ["cd ~ && rm -rf Desktop/*", "Desktop"],
    ["rm -rf .", "everything"],
    ["rm -rf ./*", "everything"],
    ["rm -rf ~", "everything"],
    ["rm -rf /", "everything"],
    ["rm -rf .git", "history"],
    ['rm -rf "$SOMEWHERE"', "which one"],
    ["for f in ~/Pictures/*; do rm $f; done", "Pictures"],
    ['bash -c "rm -rf ~/x"', "~/x"],
    ["bash <<'EOF'\nrm -rf ~/x\nEOF", "~/x"],
    ["echo $(rm -rf ~/x)", "~/x"],
    ["ls && (cd /tmp; rm -rf ~/x)", "~/x"],
    ["find ~ -name '*.log' -delete", "~"],
    ["find ~/x -type f | xargs rm", "~/x"],
    ["python3 -c \"import shutil; shutil.rmtree('/Users/sam/x')\"", "/Users/sam/x"],
    ["git reset --hard HEAD~3", "saved"],
    ["git -C ../other reset --hard", "saved"],
    ["git checkout -- .", "saved"],
    ["git clean -fdx", "never saved"],
    ["git stash drop", "aside"],
    ["git branch -D old", "branch"],
    ["git push --force-with-lease", "online copy"],
    ["git push origin +main", "online copy"],
    ["git push origin :old", "Deletes a branch"],
    ["gh repo delete a/b --yes", "GitHub"],
    ["gh api -X DELETE repos/a/b", "GitHub"],
    ["gh repo create x --public", "anyone"],
    ["npm publish", "Publishes"],
    ["npx vercel@latest --prod", "live version"],
    ["pnpm exec wrangler deploy", "live version"],
    ["psql $DATABASE_URL -c 'DROP TABLE users'", "database"],
    ["echo 'delete from users;' | psql", "database"],
    ["supabase db reset --linked", "database"],
    ["npx prisma migrate reset --force", "database"],
    ["aws s3 rm s3://b --recursive", "online"],
    ["terraform apply -auto-approve", "money"],
    ["stripe refunds create --charge ch_1", "money"],
    ["sudo ls", "full control"],
    ["sudo rm -rf ~/x", "~/x"],
    ["diskutil eraseDisk JHFS+ x disk2", "disk"],
    ["dd if=/dev/zero of=/dev/disk2", "disk"],
    ["osascript -e 'tell app \"Finder\" to empty trash'", "Trash"],
  ])("stops: %s", (command, says) => {
    expect(commandHardToUndo(command, place)).toContain(says);
  });

  it("judges an app's tool by its name", () => {
    expect(toolHardToUndo("mcp__Gmail__send_message")).toContain("Sends");
    expect(toolHardToUndo("mcp__shop__purchaseItem")).toContain("money");
    expect(toolHardToUndo("mcp__Notion__delete-page")).toContain("Deletes");
    expect(toolHardToUndo("mcp__Gmail__send_message_draft")).toBeNull();
    expect(toolHardToUndo("mcp__Gmail__search_threads")).toBeNull();
  });

  it("reads its own reason back", () => {
    expect(readHardToUndo(hardToUndoReason("Deletes it."))).toBe("Deletes it.");
    expect(readHardToUndo("Something else")).toBeNull();
    expect(readHardToUndo(undefined)).toBeNull();
  });

  it("keeps going on a command that never ends", () => {
    for (const broken of ['echo "', "echo '", "$(", "`", "cat <<EOF", "a\\", "${", "((((("])
      expect(() => commandHardToUndo(broken, place)).not.toThrow();
  });
});
