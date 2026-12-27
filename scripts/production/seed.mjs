import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function seedCatalog(client, ownTransaction = true) {
  if (ownTransaction) await client.query("BEGIN");
  try {
    // Fresh-install only. Never overwrite editorial work or historical statistics.
    await client.query(
      "LOCK TABLE problems, submissions, user_problem_progress, problem_stats IN SHARE ROW EXCLUSIVE MODE",
    );
    const {
      rows: [counts],
    } = await client.query(`SELECT
      (SELECT count(*) FROM problems)::int AS problems,
      (SELECT count(*) FROM submissions)::int AS submissions,
      (SELECT count(*) FROM user_problem_progress)::int AS progress,
      (SELECT count(*) FROM problem_stats)::int AS statistics`);
    assert.ok(Object.values(counts).every((n) => n === 0));
    const languages = (
      await client.query(
        "SELECT id,slug FROM languages WHERE is_enabled ORDER BY id",
      )
    ).rows;
    assert.deepEqual(languages.map((row) => row.slug).sort(), [
      "cpp",
      "java",
      "javascript",
      "python",
    ]);
    const id = randomUUID();
    await client.query(
      `INSERT INTO problems(id,slug,title,difficulty,description_md,input_format_md,output_format_md,
      publication_status,test_set_version,time_limit_ms,memory_limit_mb)
      VALUES($1,'two-sum','Two Sum','EASY',
      'Find the unique pair of distinct array indices whose values add to the target. Print indices in increasing order.',
      'Read n, then n integers, then the target.', 'Print the two zero-based indices separated by one space.',
      'PUBLISHED',0,2000,256)`,
      [id],
    );
    await client.query("SELECT id FROM problems WHERE id=$1 FOR UPDATE", [id]);
    await client.query(
      `INSERT INTO problem_test_cases(problem_id,input,expected_output,visibility,validation_status,sort_order)
      VALUES($1,$2,'0 1','SAMPLE','APPROVED',0)`,
      [id, "4\n2 7 11 15\n9"],
    );
    for (const language of languages) {
      const starter = {
        cpp: "#include <iostream>\nint main() { return 0; }\n",
        java: "class Main { public static void main(String[] args) { } }\n",
        python: "# Read stdin and print the answer.\n",
        javascript: "// Read stdin and print the answer.\n",
      }[language.slug];
      await client.query(
        "INSERT INTO problem_code_templates(problem_id,language_id,starter_code) VALUES($1,$2,$3)",
        [id, language.id, starter],
      );
    }
    await client.query("UPDATE problems SET test_set_version=1 WHERE id=$1", [
      id,
    ]);
    await client.query(
      "INSERT INTO problem_stats(problem_id,submissions_count,accepted_count,solved_users_count) VALUES($1,0,0,0)",
      [id],
    );
    if (ownTransaction) await client.query("COMMIT");
  } catch (error) {
    if (ownTransaction) await client.query("ROLLBACK");
    throw error;
  }
}
