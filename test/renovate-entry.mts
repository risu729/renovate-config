// Resolves the script that a renovate executable runs, so tests can import the modules next to it.
/* oxlint-disable import/no-nodejs-modules, node/no-sync */
import { readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";

// An npm tool installed with the embedded aube of mise runs through a shell shim.
// A comment in the shim names the script, relative to the shim. Bun links the executable to it.
const shimTarget = /^# aube-bin-shim v\d+ target=(?<target>.+)$/mu;

const renovateEntry = (executable: string): string => {
	const path = realpathSync(executable);
	const target = shimTarget.exec(readFileSync(path, "utf8"))?.groups?.["target"];
	return target ? realpathSync(resolve(dirname(path), target)) : path;
};

export default renovateEntry;
