/**
 * VisualSkills CLI — Main entry point and command dispatcher.
 *
 * Implements the D10 CLI flags schema for Phase 1a:
 * - Global flags: --project-root, --manifest, --config, --seed, --dry-run, --log-level, --help, -h
 * - Subcommands: init, manifest add, manifest resolve
 * - Deterministic: identical inputs → identical outputs
 * - Errors as JSON to stderr, exit 1; success as JSON to stdout, exit 0
 *
 * @module scripts/cli/index
 */

import { resolve, join, isAbsolute, basename } from "node:path";
import { readJSON, resolveProjectRoot, resolveManifestPath, resolveConfigPath, fileExists } from "./utils/paths.mjs";
import { exitError, exitSuccess, ERROR_CODES, VALID_LOG_LEVELS, formatError } from "./utils/errors.mjs";
import { bootstrapManifest } from "./manifest.mjs";
import { addEntry, resolveEntry } from "./manifest.mjs";
import { createBrief, loadBrief, validateBrief } from "./brief.mjs";
import { createClaimsRegister, loadClaimsRegister, validateClaimsRegister } from "./claims.mjs";
import { createEditorialPlan, loadEditorialPlan, validateEditorialPlanFull } from "./editorial.mjs";
import {
  handleGenreList,
  handleGenreShow,
  handleGenreValidate,
  handleGenreResolve,
  handleGenreRecommend
} from "./genre.mjs";
import { handleQaRun, handleQaFreshness } from "./qa.mjs";
import { handleInspectRun, handleInspectValidate, handleInspectResolve, handleRevisionPlan, handleRevisionValidate, handleRevisionFeedback, handleRevisionCheck } from "./inspect.mjs";
import { handleHardwareDetect, handleHardwareVerify, handleHardwareProfile, handleHardwareBenchmark } from "./hardware.mjs";

export const CLI_VERSION = "1.0";

/**
 * Supported global flags.
 * @type {ReadonlySet<string>}
 */
const GLOBAL_FLAGS = new Set([
  "--project-root",
  "--manifest",
  "--config",
  "--seed",
  "--dry-run",
  "--log-level",
  "--help",
  "-h",
]);

/**
 * Supported log levels.
 * @type {ReadonlySet<string>}
 */
const LOG_LEVELS = VALID_LOG_LEVELS;

/**
 * Parses command line arguments into structured format.
 * @param {string[]} argv - process.argv.slice(2)
 * @returns {{ globalFlags: object, subcommand: string|null, subcommandArgs: string[], rawFlags: object }}
 */
export function parseArgs(argv) {
  const globalFlags = {};
  const subcommandArgs = [];
  let subcommand = null;

  // Flag definitions with their value requirements (excluding --help/-h which are context-dependent)
  const globalFlagDefs = {
    "--project-root": { takesValue: true, key: "projectRoot" },
    "--manifest": { takesValue: true, key: "manifest" },
    "--config": { takesValue: true, key: "config" },
    "--seed": { takesValue: true, key: "seed" },
    "--dry-run": { takesValue: false, key: "dryRun" },
    "--log-level": { takesValue: true, key: "logLevel" },
    "--force": { takesValue: false, key: "force" },
  };

  const globalFlagNames = new Set(Object.keys(globalFlagDefs));
  // Subcommand-specific flags that take values
  const subcommandFlagNames = new Set(["--artifact", "--scope", "--path", "--input", "--brief-path", "--register-path", "--claim-id", "--output", "--threshold", "--min-scene-length", "--media-index", "--asset-id", "--config", "--plan-path", "--media-index", "--audio-analysis", "--brief", "--claims", "--transcript", "--genre-id", "--category", "--phase", "--implemented", "--section", "--strict", "--brief-path", "--duration-seconds", "--frame-rate", "--report", "--render", "--request", "--inspection", "--feedback", "--previous", "--item", "--action", "--actor", "--note", "--pass-limit", "--delivery-profile", "--expected-duration", "--profile", "--operation", "--codec", "--encoder", "--input"]);

  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];

    // Handle = syntax for any flag
    let flagName = arg;
    let flagValue = null;
    if (arg.startsWith("--") && arg.includes("=")) {
      flagName = arg.split("=")[0];
      flagValue = arg.split("=")[1];
    }

    // AFTER subcommand: handle subcommand-specific flags and positional args
    if (subcommand) {
      // Handle --help/-h for subcommand
      if (flagName === "--help" || flagName === "-h") {
        subcommandArgs.push(arg);
        i++;
        continue;
      }

      // Check if this is a subcommand-specific flag
      if (subcommandFlagNames.has(flagName)) {
        subcommandArgs.push(arg);
        // Consume value if next arg is not a flag (or is a negative number) and we didn't use = syntax
        if (flagValue === null && i + 1 < argv.length) {
          const nextArg = argv[i + 1];
          const isNegativeNumber = /^-\d+(\.\d+)?$/.test(nextArg);
          if (!nextArg.startsWith("-") || isNegativeNumber) {
            subcommandArgs.push(nextArg);
            i += 2;
          } else {
            i++;
          }
        } else {
          i++;
        }
        continue;
      }

      // Global flags can still appear after subcommand
      const globalFlagDef = globalFlagDefs[flagName];
      if (globalFlagDef) {
        if (globalFlagDef.takesValue) {
          const value = flagValue !== null ? flagValue : argv[i + 1];
          const isNegativeNumber = /^-\d+(\.\d+)?$/.test(value);
          if (!value || (value.startsWith("-") && !isNegativeNumber)) {
            throw createError(ERROR_CODES.MISSING_REQUIRED, `${flagName} requires a value`);
          }
          if (flagName === "--log-level" && !LOG_LEVELS.has(value)) {
            throw createError(ERROR_CODES.INVALID_LOG_LEVEL, `Invalid log level: ${value}. Valid: ${Array.from(LOG_LEVELS).join(", ")}`);
          }
          globalFlags[globalFlagDef.key] = globalFlagDef.key === "dryRun" || globalFlagDef.key === "force" ? true : value;
          i += flagValue !== null ? 1 : 2;
        } else {
          globalFlags[globalFlagDef.key] = true;
          i++;
        }
        continue;
      }

      // Positional argument
      if (!arg.startsWith("-")) {
        subcommandArgs.push(arg);
        i++;
        continue;
      }

      // Unknown flag after subcommand
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    }

    // BEFORE subcommand: handle global flags, help, subcommand detection
    // Check global flags
    const globalFlagDef = globalFlagDefs[flagName];
    if (globalFlagDef) {
      if (globalFlagDef.takesValue) {
        const value = flagValue !== null ? flagValue : argv[i + 1];
        const isNegativeNumber = /^-\d+(\.\d+)?$/.test(value);
        if (!value || (value.startsWith("-") && !isNegativeNumber)) {
          throw createError(ERROR_CODES.MISSING_REQUIRED, `${flagName} requires a value`);
        }
        if (flagName === "--log-level" && !LOG_LEVELS.has(value)) {
          throw createError(ERROR_CODES.INVALID_LOG_LEVEL, `Invalid log level: ${value}. Valid: ${Array.from(LOG_LEVELS).join(", ")}`);
        }
        globalFlags[globalFlagDef.key] = globalFlagDef.key === "dryRun" || globalFlagDef.key === "force" ? true : value;
        i += flagValue !== null ? 1 : 2;
      } else {
        globalFlags[globalFlagDef.key] = true;
        i++;
      }
      continue;
    }

    // Handle --help/-h specially - global help
    if (flagName === "--help" || flagName === "-h") {
      globalFlags.help = true;
      i++;
      continue;
    }

    // Check for unknown global flags (starts with -- but not a known global flag)
    if (flagName.startsWith("--") && !globalFlagNames.has(flagName)) {
      // Subcommand-specific flags are NOT allowed before subcommand
      if (subcommandFlagNames.has(flagName)) {
        throw createError(ERROR_CODES.UNKNOWN_FLAG, `Flag ${flagName} must come after subcommand`);
      }
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${flagName}. Valid global flags: ${Array.from(globalFlagNames).join(", ")}`);
    }

    // Subcommand detection: first non-flag argument
    if (!arg.startsWith("-")) {
      subcommand = arg;
      i++;
      continue;
    }

    // Before subcommand, any other flag-like argument is unexpected
    i++;
  }

  return { globalFlags, subcommand, subcommandArgs };
}

/**
 * Creates a structured error for argument parsing.
 * @param {string} code - Error code
 * @param {string} message - Human-readable message
 * @returns {Error} Error with code property
 */
function createError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/**
 * Loads the visualskills config file.
 * @param {string} configPath - Absolute config path
 * @returns {Promise<object>} Parsed config
 */
async function loadConfig(configPath) {
  try {
    return await readJSON(configPath);
  } catch (e) {
    if (e.code === "INVALID_JSON") {
      throw e;
    }
    if (e.code === "IO_ERROR") {
      const err = new Error(`Configuration file not found: ${configPath}`);
      err.code = ERROR_CODES.CONFIG_NOT_FOUND;
      err.details = { configPath, originalError: e.message };
      throw err;
    }
    const err = new Error(`Failed to load config: ${e.message}`);
    err.code = ERROR_CODES.CONFIG_NOT_FOUND;
    err.details = { configPath, originalError: e.message };
    throw err;
  }
}

/**
 * Prints help output for the CLI or a specific subcommand.
 * @param {string} [subcommand] - Subcommand to show help for
 * @returns {string} Help text
 */
export function printHelp(subcommand = null) {
  const lines = [];

  if (!subcommand) {
    lines.push("VisualSkills CLI v" + CLI_VERSION);
    lines.push("");
    lines.push("Usage: visualskills [global-flags] <subcommand> [subcommand-args]");
    lines.push("");
    lines.push("Global flags:");
    lines.push("  --project-root=DIR     Project root directory (default: cwd)");
    lines.push("  --manifest=PATH        Manifest file path (default: <project-root>/production-manifest.json)");
    lines.push("  --config=PATH          Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --seed=STRING          Override config seed for determinism");
    lines.push("  --dry-run              Validate only, no writes");
    lines.push("  --log-level=LEVEL      Log level: trace|verbose|info|warn|error (default: info)");
    lines.push("  --help, -h             Show this help");
    lines.push("");
    lines.push("Subcommands:");
    lines.push("  init                   Initialize a new production manifest");
    lines.push("  manifest add           Add an artifact entry to the manifest");
    lines.push("  manifest resolve       Resolve an artifact path from the manifest");
    lines.push("  brief create           Create a new intake brief (intake.json)");
    lines.push("  brief validate         Validate an existing intake brief");
    lines.push("  claims create          Create a new claims register (claims-register.json)");
    lines.push("  claims validate        Validate an existing claims register");
    lines.push("  claims resolve         Resolve a claim by ID from the claims register");
    lines.push("  analyze probe          Probe media files and create MediaIndex");
    lines.push("  analyze scenes         Detect scenes/shots in media files");
    lines.push("  analyze audio          Analyze audio tracks and create AudioAnalysis");
    lines.push("  editorial create       Create a new editorial plan (editorial-plan.json)");
    lines.push("  editorial validate     Validate an existing editorial plan");
    lines.push("  editorial resolve      Resolve editorial plan with cross-references");
    lines.push("  genre list             List all genres with implementation status");
    lines.push("  genre show             Show details of a specific genre profile");
    lines.push("  genre validate         Validate all genre profiles against schema");
    lines.push("  genre resolve          Resolve a genre against a brief");
    lines.push("  genre recommend        Produce genre-specific recommendations for an EditorialPlan");
    lines.push("  qa run                 Run unified evidence-based production QA");
    lines.push("  qa freshness           Check a QA report is still bound to current inputs");
    lines.push("  inspect run            Inspect a rendered output (RenderInspection)");
    lines.push("  inspect validate       Validate a RenderInspection report");
    lines.push("  inspect resolve        Validate + register a RenderInspection");
    lines.push("  revision plan          Create a RevisionRequest from inspection + feedback");
    lines.push("  revision validate      Validate a RevisionRequest");
    lines.push("  revision feedback      Record a feedback event on a revision item");
    lines.push("  revision check         Check revision completion");
    lines.push("  hardware detect        Report hardware capability registry (no execution tests)");
    lines.push("  hardware verify        Verify backends with tiny execution tests");
    lines.push("  hardware profile       Resolve effective execution profile + backend selection");
    lines.push("  hardware benchmark     Measure encode performance (cpu vs verified gpu)");
    lines.push("");
    lines.push("Run 'visualskills <subcommand> --help' for subcommand-specific help.");
  } else if (subcommand === "genre") {
    lines.push("visualskills genre <subcommand> [options]");
    lines.push("");
    lines.push("Genre intelligence commands for video production.");
    lines.push("");
    lines.push("Subcommands:");
    lines.push("  list                   List all 35 genres with implementation status");
    lines.push("  show                   Show details of a specific genre profile");
    lines.push("  validate               Validate genre profiles against schema");
    lines.push("  resolve                Resolve a genre against a brief");
    lines.push("  recommend              Produce genre-specific recommendations for an EditorialPlan");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "init") {
    lines.push("visualskills init [options]");
    lines.push("");
    lines.push("Initializes a new production-manifest.json at the project root.");
    lines.push("");
    lines.push("Options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --manifest=PATH      Manifest file path (default: <project-root>/production-manifest.json)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --force              Overwrite existing manifest");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "manifest add") {
    lines.push("visualskills manifest add [options]");
    lines.push("");
    lines.push("Adds an artifact entry to the production manifest.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --artifact=ID:SCOPE    Artifact identifier and scope (e.g., editorial-plan:main)");
    lines.push("  --scope=SCOPE          Scope identifier (must match --artifact scope)");
    lines.push("  --path=PATH            Filesystem path to the artifact file");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --manifest=PATH      Manifest file path (default: <project-root>/production-manifest.json)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "manifest resolve") {
    lines.push("visualskills manifest resolve [options]");
    lines.push("");
    lines.push("Resolves an artifact path from the production manifest.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --artifact=ID:SCOPE    Artifact identifier and scope (e.g., editorial-plan:main)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --manifest=PATH      Manifest file path (default: <project-root>/production-manifest.json)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "brief create") {
    lines.push("visualskills brief create [options]");
    lines.push("");
    lines.push("Creates a new intake.json from a JSON input file or stdin.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --input=PATH           Path to JSON file containing IntakeBrief, or '-' for stdin");
    lines.push("  --brief-path=PATH      Output path for intake.json (default: <project-root>/intake.json)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "brief validate") {
    lines.push("visualskills brief validate [options]");
    lines.push("");
    lines.push("Validates an existing intake.json file.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --brief-path=PATH      Path to intake.json to validate");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "claims create") {
    lines.push("visualskills claims create [options]");
    lines.push("");
    lines.push("Creates a new claims-register.json from a JSON input file or stdin.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --input=PATH           Path to JSON file containing ClaimsRegister, or '-' for stdin");
    lines.push("  --register-path=PATH   Output path for claims-register.json (default: <project-root>/claims-register.json)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "claims validate") {
    lines.push("visualskills claims validate [options]");
    lines.push("");
    lines.push("Validates an existing claims-register.json file.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --register-path=PATH   Path to claims-register.json to validate");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "claims resolve") {
    lines.push("visualskills claims resolve [options]");
    lines.push("");
    lines.push("Resolves a claim by ID from the claims register.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --claim-id=ID          Claim ID to resolve");
    lines.push("  --register-path=PATH   Path to claims-register.json");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "analyze probe") {
    lines.push("visualskills analyze probe [options]");
    lines.push("");
    lines.push("Probes media files and creates a MediaIndex (media-index.json).");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --input=PATH           Path to JSON file with array of {assetId, path}, or '-' for stdin");
    lines.push("  --output=PATH          Output path for media-index.json");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "analyze scenes") {
    lines.push("visualskills analyze scenes [options]");
    lines.push("");
    lines.push("Detects scenes/shots in media files and updates MediaIndex with shot boundaries.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --media-index=PATH     Path to existing media-index.json to update");
    lines.push("  --output=PATH          Output path for updated media-index.json");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --threshold=FLOAT      Scene detection threshold 0.0-1.0 (default: 0.4)");
    lines.push("  --min-scene-length=FLOAT  Minimum scene length in seconds (default: 0.5)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "analyze audio") {
    lines.push("visualskills analyze audio [options]");
    lines.push("");
    lines.push("Analyzes audio track from a media file and creates AudioAnalysis (audio-analysis.json).");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --media-index=PATH     Path to existing media-index.json");
    lines.push("  --asset-id=ID          Asset ID to analyze (e.g., src-01)");
    lines.push("  --output=PATH          Output path for audio-analysis.json");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --config=PATH          Optional config file for analysis parameters");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "editorial create") {
    lines.push("visualskills editorial create [options]");
    lines.push("");
    lines.push("Creates a new editorial-plan.json either from a JSON input file/stdin,");
    lines.push("or by assembling from input artifacts (brief, claims, media-index, audio-analysis).");
    lines.push("");
    lines.push("Mode 1: From JSON input");
    lines.push("  --input=PATH           Path to JSON file containing EditorialPlan, or '-' for stdin");
    lines.push("  --plan-path=PATH       Output path for editorial-plan.json");
    lines.push("");
    lines.push("Mode 2: From artifacts (genre-driven editorial intelligence, Phase 4.1)");
    lines.push("  --brief=PATH           Path to intake.json (brief)");
    lines.push("  --claims=PATH          Path to claims-register.json");
    lines.push("  --media-index=PATH     Path to media-index.json");
    lines.push("  --audio-analysis=PATH  Path to audio-analysis.json");
    lines.push("  --genre-id=ID          Registered genre ID (required; see `genre list`)");
    lines.push("  --duration-seconds=N   Target duration (else brief.production.requestedDurationSeconds)");
    lines.push("  --frame-rate=N         Timeline frame rate (default: config frameRate or 30)");
    lines.push("  --transcript=PATH      Path to transcript.json (optional)");
    lines.push("  --plan-path=PATH       Output path for editorial-plan.json");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "editorial validate") {
    lines.push("visualskills editorial validate [options]");
    lines.push("");
    lines.push("Validates an existing editorial-plan.json file, optionally against MediaIndex and AudioAnalysis.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --plan-path=PATH       Path to editorial-plan.json to validate");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --media-index=PATH     Path to media-index.json for cross-reference validation");
    lines.push("  --audio-analysis=PATH  Path to audio-analysis.json for anchor validation");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "editorial resolve") {
    lines.push("visualskills editorial resolve [options]");
    lines.push("");
    lines.push("Validates an editorial plan and registers it in the manifest with full cross-reference resolution.");
    lines.push("Runs authoritative production QA over the same artefacts: a plan asserting ready");
    lines.push("only registers/exits 0 when QA recomputes ready/ready-with-warnings. Registration");
    lines.push("alone records existence, never QA approval.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --plan-path=PATH       Path to editorial-plan.json");
    lines.push("  --media-index=PATH     Path to media-index.json");
    lines.push("  --audio-analysis=PATH  Path to audio-analysis.json");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --brief=PATH           Path to intake.json (required for authoritative ready verdicts)");
    lines.push("  --claims=PATH          Path to claims-register.json (required for authoritative ready verdicts)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --manifest=PATH      Manifest file path (default: <project-root>/production-manifest.json)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --seed=STRING          Override config seed for determinism");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "qa") {
    lines.push("visualskills qa <subcommand> [options]");
    lines.push("");
    lines.push("Unified evidence-based QA for the production pipeline (Phase 5).");
    lines.push("QA recomputes readiness from actual artefacts; a plan's own assertions are never trusted.");
    lines.push("");
    lines.push("Subcommands:");
    lines.push("  run                    Evaluate a production and emit a deterministic QA report");
    lines.push("  freshness              Verify a QA report still matches current inputs (stale = exit 1)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "qa freshness") {
    lines.push("visualskills qa freshness [options]");
    lines.push("");
    lines.push("Verifies a QA report's input fingerprints against current artefacts.");
    lines.push("Exit 1 when the report is stale (any evaluated input changed or vanished).");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --report=PATH          Path to qa-report.json");
    lines.push("");
    lines.push("Optional options (defaults taken from the report's recorded paths):");
    lines.push("  --plan-path=PATH       Path to editorial-plan.json");
    lines.push("  --media-index=PATH     Path to media-index.json");
    lines.push("  --audio-analysis=PATH  Path to audio-analysis.json");
    lines.push("  --brief=PATH           Path to intake.json");
    lines.push("  --claims=PATH          Path to claims-register.json");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "hardware") {
    lines.push("visualskills hardware <subcommand> [options]");
    lines.push("");
    lines.push("Hardware-aware execution (Phase 7). Detection distinguishes detected vs");
    lines.push("driver/runtime present vs backend supported vs execution-verified.");
    lines.push("Remotion/Chromium rendering is a separate capability and is never");
    lines.push("reported as GPU-accelerated by this layer.");
    lines.push("");
    lines.push("Subcommands:");
    lines.push("  detect                 Capability registry snapshot (no execution tests)");
    lines.push("  verify                 Run tiny execution tests for candidate backends");
    lines.push("  profile                Resolve effective profile (cli > config > auto) + selection");
    lines.push("  benchmark              Measure encode on identical input (cpu vs verified gpu)");
    lines.push("");
    lines.push("Profiles:");
    lines.push("  auto                   Verified hardware backend where present, else CPU fallback");
    lines.push("  cpu                    Force software execution (fully functional without GPU)");
    lines.push("  gpu                    Require a verified backend; fail clearly when unavailable");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "hardware detect") {
    lines.push("visualskills hardware detect [options]");
    lines.push("Prints the capability registry from detection only (no execution tests).");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "hardware verify") {
    lines.push("visualskills hardware verify [options]");
    lines.push("Runs tiny execution tests (0.5s lavfi encodes/decodes) for candidate backends");
    lines.push("and prints the registry with verified/failed states.");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "hardware profile") {
    lines.push("visualskills hardware profile [options]");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --profile=auto|cpu|gpu  Execution profile (else config executionProfile, else auto)");
    lines.push("  --operation=encode|decode  Operation to select a backend for (default: encode)");
    lines.push("  --codec=h264|hevc|av1     Codec for encode selection (default: h264)");
    lines.push("  --encoder=NAME          Preferred hardware encoder (must be verified)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "hardware benchmark") {
    lines.push("visualskills hardware benchmark [options]");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --input=PATH         Media file to encode (inside project root)");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --profile=auto|cpu|gpu  Execution profile (default: config or auto)");
    lines.push("  --codec=h264|hevc|av1     Codec to benchmark (default: h264)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "inspect") {
    lines.push("visualskills inspect <subcommand> [options]");
    lines.push("");
    lines.push("Stage 08 render inspection (Phase 6): technical, visual and editorial checks");
    lines.push("with explicit detectors. Inspection never modifies the rendered file.");
    lines.push("");
    lines.push("Subcommands:");
    lines.push("  run                    Inspect a rendered output -> RenderInspection 1.0");
    lines.push("  validate               Validate a RenderInspection report (+optional render hash)");
    lines.push("  resolve                Validate + register a RenderInspection in the manifest");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "inspect run") {
    lines.push("visualskills inspect run [options]");
    lines.push("");
    lines.push("Inspects a rendered video. Detectors: ffprobe metadata, loudness (via delivery");
    lines.push("profile), black/freeze/silence filters, sampled luminance flicker, scdet cuts");
    lines.push("vs EditorialPlan boundaries/beat anchors, contact-sheet shot identity.");
    lines.push("Safe-area/text/composition checks are reported unevaluated (no such detector).");
    lines.push("Exit 1 when overallStatus is fail or blocked (evaluation still completes).");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --render=PATH          Rendered video file (inside project root)");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --plan-path=PATH       Path to editorial-plan.json (editorial comparisons)");
    lines.push("  --media-index=PATH     Path to media-index.json (contact-sheet identity)");
    lines.push("  --audio-analysis=PATH  Path to audio-analysis.json (beat anchors)");
    lines.push("  --delivery-profile=ID  Delivery profile for loudness/codec compliance");
    lines.push("  --expected-duration=N  Expected duration seconds (else plan timeline)");
    lines.push("  --output=PATH          Report path (default: <project-root>/render-inspection.json)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "inspect validate") {
    lines.push("visualskills inspect validate [options]");
    lines.push("");
    lines.push("Validates a RenderInspection report (schema + blocking logic).");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --report=PATH          Path to render-inspection.json");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --render=PATH          Re-verify the render file digest (stale reports fail)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "inspect resolve") {
    lines.push("visualskills inspect resolve [options]");
    lines.push("");
    lines.push("Validates a RenderInspection and registers it in the manifest (existence only).");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --report=PATH          Path to render-inspection.json");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --render=PATH          Re-verify the render file digest before registering");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "revision") {
    lines.push("visualskills revision <subcommand> [options]");
    lines.push("");
    lines.push("Revision feedback and planning (Phase 6). RevisionRequest 1.0 artifacts");
    lines.push("reference inspection findings and human feedback; they never rewrite the");
    lines.push("EditorialPlan or production artefacts. Corrections are executed by the");
    lines.push("owning stage and verified by re-inspection or human review.");
    lines.push("");
    lines.push("Subcommands:");
    lines.push("  plan                   Create a RevisionRequest from inspection + feedback");
    lines.push("  validate               Validate a RevisionRequest (+finding cross-checks)");
    lines.push("  feedback               Record a feedback event on one revision item");
    lines.push("  check                  Completion verdict (exit 1 unless complete)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "revision plan") {
    lines.push("visualskills revision plan [options]");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --inspection=PATH      Path to render-inspection.json");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --feedback=PATH        Human feedback JSON array or {items:[...]}");
    lines.push("  --previous=PATH        Previous RevisionRequest (passNumber+1, history chain)");
    lines.push("  --pass-limit=N         Revision pass limit (default: 2)");
    lines.push("  --output=PATH          Output path (default: <project-root>/revision-request.json)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "revision validate") {
    lines.push("visualskills revision validate [options]");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --request=PATH         Path to revision-request.json");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --inspection=PATH      Cross-check finding references against the report");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "revision feedback") {
    lines.push("visualskills revision feedback [options]");
    lines.push("");
    lines.push("Appends a history event to one revision item (history is never rewritten).");
    lines.push("Actions: addressed | verified | accepted-risk (warnings only) | rejected | reopen");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --request=PATH         Path to revision-request.json");
    lines.push("  --item=ID              Revision item ID (rev-item-NNN)");
    lines.push("  --action=ACTION        addressed|verified|accepted-risk|rejected|reopen");
    lines.push("  --actor=NAME           Reviewer attribution (required)");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --note=TEXT            Event note");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --dry-run            Validate only, no writes");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "revision check") {
    lines.push("visualskills revision check [options]");
    lines.push("");
    lines.push("Completion verdict: error items must be verified; warnings may be");
    lines.push("verified/accepted-risk/rejected. Exit 1 unless complete.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --request=PATH         Path to revision-request.json");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "qa run") {
    lines.push("visualskills qa run [options]");
    lines.push("");
    lines.push("Runs unified production QA. Exit 1 when readiness is blocked; the report is still printed.");
    lines.push("Successful execution means the evaluation completed — not that the production passed.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --plan-path=PATH       Path to editorial-plan.json");
    lines.push("  --media-index=PATH     Path to media-index.json");
    lines.push("  --audio-analysis=PATH  Path to audio-analysis.json");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --brief=PATH           Path to intake.json (omission blocks readiness: missing evidence)");
    lines.push("  --claims=PATH          Path to claims-register.json (omission blocks readiness: missing evidence)");
    lines.push("  --output=PATH          Also write qa-report.json to this path");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "genre list") {
    lines.push("visualskills genre list [options]");
    lines.push("");
    lines.push("Lists all 35 genres with implementation status (Phase 4 implemented, Phase 8 planned).");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --category=CAT         Filter by category (commercial|trailer|social|corporate|education|film)");
    lines.push("  --phase=NUM            Filter by phase (4|8)");
    lines.push("  --implemented=BOOL     Filter by implementation status (true|false)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "genre show") {
    lines.push("visualskills genre show [options]");
    lines.push("");
    lines.push("Shows details of a specific genre profile.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --genre-id=ID          Genre ID (e.g., commercial/product-commercial)");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --section=NAME         Only show specific section (can be repeated)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "genre validate") {
    lines.push("visualskills genre validate [options]");
    lines.push("");
    lines.push("Validates all genre profiles against the schema. By default, only Phase 4 profiles are required to pass.");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --strict               Require all 35 genres to exist and validate (Phase 8 included)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "genre resolve") {
    lines.push("visualskills genre resolve [options]");
    lines.push("");
    lines.push("Resolves a genre against a brief to validate compatibility.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --genre-id=ID          Genre ID (e.g., commercial/product-commercial)");
    lines.push("  --brief-path=PATH      Path to intake.json brief (validated IntakeBrief 1.0)");
    lines.push("");
    lines.push("Optional options:");
    lines.push("  --duration-seconds=N   Duration to check (else brief-production requested duration)");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else if (subcommand === "genre recommend") {
    lines.push("visualskills genre recommend [options]");
    lines.push("");
    lines.push("Produces genre-specific recommendations for an existing EditorialPlan.");
    lines.push("");
    lines.push("Required options:");
    lines.push("  --genre-id=ID          Genre ID (e.g., commercial/product-commercial)");
    lines.push("  --plan-path=PATH       Path to editorial-plan.json");
    lines.push("");
    lines.push("Global options:");
    lines.push("  --project-root=DIR   Project root directory (default: cwd)");
    lines.push("  --config=PATH        Config file path (default: <project-root>/visualskills.config.json)");
    lines.push("  --help, -h           Show this help");
  } else {
    lines.push(`Unknown subcommand: ${subcommand}`);
    lines.push("Run 'visualskills --help' for available subcommands.");
  }

  return lines.join("\n");
}

/**
 * Generates a deterministic ISO timestamp from a seed string.
 * @param {string} seed - Seed string
 * @returns {string} ISO timestamp
 */
function generateDeterministicTimestamp(seed) {
  // Simple deterministic hash from seed
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash) + seed.charCodeAt(i);
    hash |= 0;
  }
  // Use hash to create a fixed date (epoch + hash milliseconds, clamped to valid range)
  const baseTime = 1700000000000; // Fixed base: 2023-11-14
  const offset = Math.abs(hash) % 86400000; // Within one day
  return new Date(baseTime + offset).toISOString();
}

/**
 * Handles the init subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args (should be empty)
 * @returns {Promise<object>} Result object
 */
async function handleInit(globalFlags, subcommandArgs) {
  if (subcommandArgs.length > 0) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `init takes no positional arguments, got: ${subcommandArgs.join(" ")}`);
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const manifestPath = resolveManifestPath(globalFlags.manifest, projectRoot);

  // Generate deterministic timestamp from seed (config seed or CLI seed)
  const seed = globalFlags.seed || config?.seed || "default-seed";
  const timestamp = generateDeterministicTimestamp(seed);

  const manifest = await bootstrapManifest(
    projectRoot,
    manifestPath,
    config,
    globalFlags.force === true,
    globalFlags.dryRun === true,
    timestamp
  );

  return {
    success: true,
    action: "init",
    manifestPath,
    projectId: manifest.projectId,
    createdAt: manifest.createdAt,
    dryRun: globalFlags.dryRun === true,
  };
}

/**
 * Parses subcommand-specific flags for brief create/validate.
 * @param {string[]} args - Subcommand args
 * @returns {object} Parsed flags
 */
function parseBriefFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith("--input")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--input requires a value");
      }
      flags.input = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--brief-path")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--brief-path requires a value");
      }
      flags.briefPath = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}

/**
 * Parses subcommand-specific flags for claims create/validate/resolve.
 * @param {string[]} args - Subcommand args
 * @returns {object} Parsed flags
 */
function parseClaimsFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith("--input")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--input requires a value");
      }
      flags.input = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--register-path")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--register-path requires a value");
      }
      flags.registerPath = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--claim-id")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--claim-id requires a value");
      }
      flags.claimId = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}

/**
 * Parses subcommand-specific flags for manifest add/resolve.
 * @param {string[]} args - Subcommand args
 * @returns {object} Parsed flags
 */
function parseManifestFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith("--artifact")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--artifact requires a value");
      }
      flags.artifact = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--scope")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--scope requires a value");
      }
      flags.scope = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--path")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--path requires a value");
      }
      flags.path = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}

/**
 * Parses subcommand-specific flags for analyze probe/scenes.
 * @param {string[]} args - Subcommand args
 * @returns {object} Parsed flags
 */
function parseAnalyzeFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith("--input")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--input requires a value");
      }
      flags.input = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--output")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--output requires a value");
      }
      flags.output = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--media-index")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--media-index requires a value");
      }
      flags.mediaIndex = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--threshold")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      const isNegativeNumber = /^-\d+(\.\d+)?$/.test(value);
      if (!value || (value.startsWith("-") && !isNegativeNumber)) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--threshold requires a value");
      }
      const parsed = parseFloat(value);
      if (isNaN(parsed) || parsed < 0 || parsed > 1) {
        throw createError(ERROR_CODES.INVALID_ARGUMENT, "--threshold must be a number between 0 and 1");
      }
      flags.threshold = parsed;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--min-scene-length")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      const isNegativeNumber = /^-\d+(\.\d+)?$/.test(value);
      if (!value || (value.startsWith("-") && !isNegativeNumber)) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--min-scene-length requires a value");
      }
      const parsed = parseFloat(value);
      if (isNaN(parsed) || parsed < 0) {
        throw createError(ERROR_CODES.INVALID_ARGUMENT, "--min-scene-length must be a non-negative number");
      }
      flags.minSceneLength = parsed;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}

/**
 * Parses subcommand-specific flags for analyze audio.
 * @param {string[]} args - Subcommand args
 * @returns {object} Parsed flags
 */
function parseAudioFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith("--media-index")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--media-index requires a value");
      }
      flags.mediaIndex = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--asset-id")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--asset-id requires a value");
      }
      flags.assetId = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--output")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--output requires a value");
      }
      flags.output = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--config")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--config requires a value");
      }
      flags.config = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}

/**
 * Parses subcommand-specific flags for editorial create/validate/resolve.
 * @param {string[]} args - Subcommand args
 * @returns {object} Parsed flags
 */
function parseEditorialFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith("--input")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--input requires a value");
      }
      flags.input = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--plan-path")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--plan-path requires a value");
      }
      flags.planPath = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--media-index")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--media-index requires a value");
      }
      flags.mediaIndex = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--audio-analysis")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--audio-analysis requires a value");
      }
      flags.audioAnalysis = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--brief")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--brief requires a value");
      }
      flags.brief = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--claims")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--claims requires a value");
      }
      flags.claims = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--transcript")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--transcript requires a value");
      }
      flags.transcript = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--genre-id")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--genre-id requires a value");
      }
      flags.genreId = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--duration-seconds")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--duration-seconds requires a value");
      }
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw createError(ERROR_CODES.INVALID_ARGUMENT, `--duration-seconds must be a positive number, got: ${value}`);
      }
      flags.durationSeconds = parsed;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--frame-rate")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--frame-rate requires a value");
      }
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        throw createError(ERROR_CODES.INVALID_ARGUMENT, `--frame-rate must be a positive integer, got: ${value}`);
      }
      flags.frameRate = parsed;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}

/**
 * Handles the manifest add subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleManifestAdd(globalFlags, subcommandArgs) {
  const flags = parseManifestFlags(subcommandArgs);

  if (flags.help) {
    return { help: "manifest add" };
  }

  // Validate required flags
  if (!flags.artifact) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--artifact is required");
  }
  if (!flags.scope) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--scope is required");
  }
  if (!flags.path) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--path is required");
  }

  // Parse artifactId:scopeId from --artifact
  const artifactParts = flags.artifact.split(":");
  if (artifactParts.length !== 2) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, "--artifact must be in format ID:SCOPE (e.g., editorial-plan:main)");
  }
  const [artifactId, artifactScopeId] = artifactParts;

  // Validate scope matches
  if (artifactScopeId !== flags.scope) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `--artifact scope (${artifactScopeId}) must match --scope (${flags.scope})`);
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const manifestPath = resolveManifestPath(globalFlags.manifest, projectRoot);
  const filePath = resolve(flags.path);

  // Generate deterministic timestamp from seed (config seed or CLI seed)
  const seed = globalFlags.seed || config?.seed || "default-seed";
  const timestamp = generateDeterministicTimestamp(seed);

  const entry = await addEntry(
    manifestPath,
    artifactId,
    flags.scope,
    filePath,
    projectRoot,
    config,
    globalFlags.dryRun === true,
    timestamp
  );

  return {
    success: true,
    action: "manifest add",
    manifestPath,
    entry: {
      artifactId: entry.artifactId,
      scopeId: entry.scopeId,
      path: entry.path,
      sha256: entry.sha256,
      addedAt: entry.addedAt,
    },
    dryRun: globalFlags.dryRun === true,
  };
}

/**
 * Handles the manifest resolve subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleManifestResolve(globalFlags, subcommandArgs) {
  const flags = parseManifestFlags(subcommandArgs);

  if (flags.help) {
    return { help: "manifest resolve" };
  }

  // Validate required flags
  if (!flags.artifact) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--artifact is required");
  }

  // Parse artifactId:scopeId from --artifact
  const artifactParts = flags.artifact.split(":");
  if (artifactParts.length !== 2) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, "--artifact must be in format ID:SCOPE (e.g., editorial-plan:main)");
  }
  const [artifactId, scopeId] = artifactParts;

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const manifestPath = resolveManifestPath(globalFlags.manifest, projectRoot);

  const { absolutePath, entry } = await resolveEntry(
    manifestPath,
    artifactId,
    scopeId,
    projectRoot,
    config?.projectId || "default-project"
  );

  return {
    success: true,
    action: "manifest resolve",
    manifestPath,
    artifactId,
    scopeId,
    absolutePath,
    entry: {
      artifactId: entry.artifactId,
      scopeId: entry.scopeId,
      path: entry.path,
      sha256: entry.sha256,
      addedAt: entry.addedAt,
    },
  };
}

/**
 * Handles the brief create subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleBriefCreate(globalFlags, subcommandArgs) {
  const flags = parseBriefFlags(subcommandArgs);

  if (flags.help) {
    return { help: "brief create" };
  }

  // Validate required flags
  if (!flags.input) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--input is required");
  }
  if (!flags.briefPath) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--brief-path is required");
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const briefPath = resolve(flags.briefPath);

  // Validate brief path is within project root
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, briefPath);

  // Read input
  let input;
  if (flags.input === "-") {
    // Read from stdin
    const { readFile } = await import("node:fs/promises");
    const stdin = await readFile(0, "utf8");
    input = JSON.parse(stdin);
  } else {
    const inputPath = resolve(flags.input);
    input = await readJSON(inputPath);
  }

  // Generate deterministic timestamp from seed
  const seed = globalFlags.seed || config?.seed || "default-seed";
  const timestamp = generateDeterministicTimestamp(seed);

  // Ensure timestamp is in the brief if not present
  if (!input.createdAt) {
    input.createdAt = timestamp;
  }

  const brief = await createBrief(input, briefPath, globalFlags.dryRun === true);

  await registerArtifact(globalFlags, projectRoot, config, "brief", basename(briefPath, ".json"), briefPath);

  return {
    success: true,
    action: "brief create",
    briefPath,
    status: brief.status,
    projectId: brief.project?.projectId || null,
    dryRun: globalFlags.dryRun === true,
  };
}

/**
 * Handles the brief validate subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleBriefValidate(globalFlags, subcommandArgs) {
  const flags = parseBriefFlags(subcommandArgs);

  if (flags.help) {
    return { help: "brief validate" };
  }

  // Validate required flags
  if (!flags.briefPath) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--brief-path is required");
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const briefPath = resolve(flags.briefPath);

  const brief = await loadBrief(briefPath);

  return {
    success: true,
    action: "brief validate",
    briefPath,
    status: brief.status,
    projectId: brief.project?.projectId || null,
    claimCandidatesCount: brief.claimCandidates?.length || 0,
    deliverablesCount: brief.deliverables?.length || 0,
    blockingIssuesCount: brief.blockingIssues?.length || 0,
  };
}

/**
 * Handles the claims create subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleClaimsCreate(globalFlags, subcommandArgs) {
  const flags = parseClaimsFlags(subcommandArgs);

  if (flags.help) {
    return { help: "claims create" };
  }

  // Validate required flags
  if (!flags.input) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--input is required");
  }
  if (!flags.registerPath) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--register-path is required");
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const registerPath = resolve(flags.registerPath);

  // Validate register path is within project root
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, registerPath);

  // Read input
  let input;
  if (flags.input === "-") {
    const { readFile } = await import("node:fs/promises");
    const stdin = await readFile(0, "utf8");
    input = JSON.parse(stdin);
  } else {
    const inputPath = resolve(flags.input);
    input = await readJSON(inputPath);
  }

  // Generate deterministic timestamp from seed
  const seed = globalFlags.seed || config?.seed || "default-seed";
  const timestamp = generateDeterministicTimestamp(seed);

  // Ensure timestamp is in the register if not present
  if (!input.createdAt) {
    input.createdAt = timestamp;
  }

  const register = await createClaimsRegister(input, registerPath, globalFlags.dryRun === true);

  await registerArtifact(globalFlags, projectRoot, config, "claims-register", basename(registerPath, ".json"), registerPath);

  return {
    success: true,
    action: "claims create",
    registerPath,
    status: register.status,
    claimsCount: register.claims?.length || 0,
    refusedClaimsCount: register.refusedClaims?.length || 0,
    dryRun: globalFlags.dryRun === true,
  };
}

/**
 * Handles the claims validate subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleClaimsValidate(globalFlags, subcommandArgs) {
  const flags = parseClaimsFlags(subcommandArgs);

  if (flags.help) {
    return { help: "claims validate" };
  }

  // Validate required flags
  if (!flags.registerPath) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--register-path is required");
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const registerPath = resolve(flags.registerPath);

  const register = await loadClaimsRegister(registerPath);

  return {
    success: true,
    action: "claims validate",
    registerPath,
    status: register.status,
    claimsCount: register.claims?.length || 0,
    refusedClaimsCount: register.refusedClaims?.length || 0,
    corePromiseVerdict: register.corePromiseAssessment?.verdict || null,
  };
}

/**
 * Handles the claims resolve subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleClaimsResolve(globalFlags, subcommandArgs) {
  const flags = parseClaimsFlags(subcommandArgs);

  if (flags.help) {
    return { help: "claims resolve" };
  }

  // Validate required flags
  if (!flags.claimId) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--claim-id is required");
  }
  if (!flags.registerPath) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--register-path is required");
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const registerPath = resolve(flags.registerPath);

  const register = await loadClaimsRegister(registerPath);

  const claim = register.claims.find(c => c.id === flags.claimId);
  if (!claim) {
    const err = new Error(`Claim not found in register: ${flags.claimId}`);
    err.code = ERROR_CODES.ARTIFACT_NOT_FOUND; // Reuse existing code
    err.details = { registerPath, claimId: flags.claimId, availableClaims: register.claims.map(c => c.id) };
    throw err;
  }

  return {
    success: true,
    action: "claims resolve",
    registerPath,
    claimId: flags.claimId,
    claim,
  };
}

/**
 * Handles the analyze probe subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleAnalyzeProbe(globalFlags, subcommandArgs) {
  const flags = parseAnalyzeFlags(subcommandArgs);

  if (flags.help) {
    return { help: "analyze probe" };
  }

  // Validate required flags
  if (!flags.input) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--input is required");
  }
  if (!flags.output) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--output is required");
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const outputPath = resolve(flags.output);

  // Validate output path is within project root
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, outputPath);

  // Read input
  let inputs;
  if (flags.input === "-") {
    const { readFile } = await import("node:fs/promises");
    const stdin = await readFile(0, "utf8");
    inputs = JSON.parse(stdin);
  } else {
    const inputPath = resolve(flags.input);
    inputs = await readJSON(inputPath);
  }

  // Validate inputs format
  if (!Array.isArray(inputs)) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, "--input must be a JSON array of {assetId, path} objects");
  }
  for (const item of inputs) {
    if (!item.assetId || !item.path) {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, "Each input item must have assetId and path");
    }
  }

  // Build MediaIndex
  const { buildMediaIndex } = await import("../analyze/probe.mjs");
  const mediaIndex = await buildMediaIndex(inputs, projectRoot);

  // Validate MediaIndex
  const { validateMediaIndex } = await import("../analyze/probe.mjs");
  const validation = validateMediaIndex(mediaIndex);
  if (!validation.valid) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `Invalid MediaIndex: ${validation.errors.join("; ")}`);
  }

  // Save if not dry run
  if (!globalFlags.dryRun) {
    const { saveMediaIndex } = await import("../analyze/probe.mjs");
    await saveMediaIndex(mediaIndex, outputPath);

    // Register in manifest (idempotent: probe -> scenes updates same artifact)
    await registerArtifact(globalFlags, projectRoot, config, "media-index", "main", outputPath);
  }

  return {
    success: true,
    action: "analyze probe",
    mediaIndexId: mediaIndex.mediaIndexId,
    sourcesCount: mediaIndex.sources.length,
    outputPath: globalFlags.dryRun ? null : outputPath,
    dryRun: globalFlags.dryRun === true,
  };
}

/**
 * Handles the analyze scenes subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleAnalyzeScenes(globalFlags, subcommandArgs) {
  const flags = parseAnalyzeFlags(subcommandArgs);

  if (flags.help) {
    return { help: "analyze scenes" };
  }

  // Validate required flags
  if (!flags.mediaIndex) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--media-index is required");
  }
  if (!flags.output) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--output is required");
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const mediaIndexPath = resolve(flags.mediaIndex);
  const outputPath = resolve(flags.output);

  // Validate paths are within project root
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, mediaIndexPath);
  validateContainment(projectRoot, outputPath);

  // Load existing MediaIndex
  const { loadMediaIndex, validateMediaIndex } = await import("../analyze/probe.mjs");
  const mediaIndex = await loadMediaIndex(mediaIndexPath);

  const validation = validateMediaIndex(mediaIndex);
  if (!validation.valid) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `Invalid input MediaIndex: ${validation.errors.join("; ")}`);
  }

  // Process scenes
  const { processMediaIndex } = await import("../analyze/scenes.mjs");
  const updatedMediaIndex = await processMediaIndex(mediaIndex, projectRoot, {
    threshold: flags.threshold,
    minSceneLength: flags.minSceneLength
  });

  // Validate updated MediaIndex
  const updatedValidation = validateMediaIndex(updatedMediaIndex);
  if (!updatedValidation.valid) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `Invalid updated MediaIndex: ${updatedValidation.errors.join("; ")}`);
  }

  // Save if not dry run
  if (!globalFlags.dryRun) {
    const { saveMediaIndex } = await import("../analyze/probe.mjs");
    await saveMediaIndex(updatedMediaIndex, outputPath);

    // Register in manifest (idempotent: probe -> scenes updates same artifact)
    await registerArtifact(globalFlags, projectRoot, config, "media-index", "main", outputPath);
  }

  return {
    success: true,
    action: "analyze scenes",
    mediaIndexId: updatedMediaIndex.mediaIndexId,
    sourcesCount: updatedMediaIndex.sources.length,
    shotsCount: updatedMediaIndex.shots.length,
    outputPath: globalFlags.dryRun ? null : outputPath,
    dryRun: globalFlags.dryRun === true,
  };
}

/**
 * Handles the analyze audio subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleAnalyzeAudio(globalFlags, subcommandArgs) {
  const flags = parseAudioFlags(subcommandArgs);

  if (flags.help) {
    return { help: "analyze audio" };
  }

  // Validate required flags
  if (!flags.mediaIndex) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--media-index is required");
  }
  if (!flags.assetId) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--asset-id is required");
  }
  if (!flags.output) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--output is required");
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  
  // Resolve paths relative to project root (not cwd)
  const mediaIndexPath = isAbsolute(flags.mediaIndex) ? resolve(flags.mediaIndex) : join(projectRoot, flags.mediaIndex);
  const outputPath = isAbsolute(flags.output) ? resolve(flags.output) : join(projectRoot, flags.output);
  const configPath = flags.config ? (isAbsolute(flags.config) ? resolve(flags.config) : join(projectRoot, flags.config)) : null;

  // Validate paths are within project root
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, mediaIndexPath);
  validateContainment(projectRoot, outputPath);
  if (configPath) {
    validateContainment(projectRoot, configPath);
  }

  // Load existing MediaIndex
  const { loadMediaIndex, validateMediaIndex } = await import("../analyze/probe.mjs");
  const mediaIndex = await loadMediaIndex(mediaIndexPath);

  const validation = validateMediaIndex(mediaIndex);
  if (!validation.valid) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `Invalid input MediaIndex: ${validation.errors.join("; ")}`);
  }

  // Check if asset exists and has audio
  const source = mediaIndex.sources.find(s => s.assetId === flags.assetId);
  if (!source) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `Asset not found in MediaIndex: ${flags.assetId}`);
  }
  if (!source.readable) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `Asset ${flags.assetId} is not readable`);
  }
  if (!source.hasAudio) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `Asset ${flags.assetId} has no audio stream`);
  }

  // Run audio analysis
  const { analyzeAudio } = await import("../analyze/audio.mjs");
  let result;
  if (globalFlags.dryRun) {
    result = await analyzeAudio(mediaIndexPath, flags.assetId, projectRoot, { dryRun: true });
  } else {
    result = await analyzeAudio(mediaIndexPath, flags.assetId, projectRoot, {
      outputPath,
      configPath
    });
  }

  // Save if not dry run (Python script already saves, but we validate)
  if (!globalFlags.dryRun) {
    const { loadAudioAnalysis, validateAudioAnalysis } = await import("../analyze/audio.mjs");
    const audioAnalysis = await loadAudioAnalysis(outputPath);
    
    const audioValidation = validateAudioAnalysis(audioAnalysis);
    if (!audioValidation.valid) {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Invalid AudioAnalysis: ${audioValidation.errors.join("; ")}`);
    }

    // Register in manifest
    const manifestPath = resolveManifestPath(globalFlags.manifest, projectRoot);
    const seed = globalFlags.seed || config?.seed || "default-seed";
    const timestamp = generateDeterministicTimestamp(seed);
    const { addEntry } = await import("./manifest.mjs");
    await addEntry(
      manifestPath,
      "audio-analysis",
      flags.assetId, // Use assetId as scope
      outputPath,
      projectRoot,
      config,
      globalFlags.dryRun === true,
      timestamp
    );
  }

  return {
    success: true,
    action: "analyze audio",
    analysisId: result.analysisId,
    assetId: flags.assetId,
    outputPath: globalFlags.dryRun ? null : outputPath,
    dryRun: globalFlags.dryRun === true,
  };
}

/**
 * Registers an artifact in the manifest, idempotently for the same path.
 * Re-registering the same artifact:scope at a different path surfaces the
 * manifest override conflict from addEntry (fail-visible, never silent).
 */
async function registerArtifact(globalFlags, projectRoot, config, artifactId, scopeId, filePath) {
  if (globalFlags.dryRun) return;
  const manifestPath = resolveManifestPath(globalFlags.manifest, projectRoot);
  if (await fileExists(manifestPath)) {
    try {
      const existing = await resolveEntry(manifestPath, artifactId, scopeId, projectRoot, config?.projectId);
      if (existing.absolutePath === resolve(filePath)) return;
    } catch (e) {
      if (!e.code || e.code !== ERROR_CODES.ARTIFACT_NOT_FOUND) throw e;
    }
  }
  const seed = globalFlags.seed || config?.seed || "default-seed";
  const timestamp = generateDeterministicTimestamp(seed);
  const { addEntry: add } = await import("./manifest.mjs");
  await add(manifestPath, artifactId, scopeId, filePath, projectRoot, config, false, timestamp);
}

/**
 * Handles the editorial create subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleEditorialCreate(globalFlags, subcommandArgs) {
  const flags = parseEditorialFlags(subcommandArgs);

  if (flags.help) {
    return { help: "editorial create" };
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);

  // Mode 2: Create from artifacts (Phase 3 editorial intelligence)
  if (flags.brief && flags.claims && flags.mediaIndex && flags.audioAnalysis) {
    // Validate required artifact flags
    if (!flags.brief) {
      throw createError(ERROR_CODES.MISSING_REQUIRED, "--brief is required for artifact mode");
    }
    if (!flags.claims) {
      throw createError(ERROR_CODES.MISSING_REQUIRED, "--claims is required for artifact mode");
    }
    if (!flags.mediaIndex) {
      throw createError(ERROR_CODES.MISSING_REQUIRED, "--media-index is required for artifact mode");
    }
    if (!flags.audioAnalysis) {
      throw createError(ERROR_CODES.MISSING_REQUIRED, "--audio-analysis is required for artifact mode");
    }
    if (!flags.planPath) {
      throw createError(ERROR_CODES.MISSING_REQUIRED, "--plan-path is required");
    }
    if (!flags.genreId) {
      throw createError(ERROR_CODES.MISSING_REQUIRED, "--genre-id is required for artifact mode (genre-driven planning is mandatory; loadable taxonomy ids via `genre list`)");
    }

    // Resolve artifact paths
    const briefPath = isAbsolute(flags.brief) ? resolve(flags.brief) : join(projectRoot, flags.brief);
    const claimsPath = isAbsolute(flags.claims) ? resolve(flags.claims) : join(projectRoot, flags.claims);
    const mediaIndexPath = isAbsolute(flags.mediaIndex) ? resolve(flags.mediaIndex) : join(projectRoot, flags.mediaIndex);
    const audioAnalysisPath = isAbsolute(flags.audioAnalysis) ? resolve(flags.audioAnalysis) : join(projectRoot, flags.audioAnalysis);
    const transcriptPath = flags.transcript ? (isAbsolute(flags.transcript) ? resolve(flags.transcript) : join(projectRoot, flags.transcript)) : null;
    const planPathArtifact = isAbsolute(flags.planPath) ? resolve(flags.planPath) : join(projectRoot, flags.planPath);

    // Validate containment
    const { validateContainment } = await import("./utils/paths.mjs");
    validateContainment(projectRoot, briefPath);
    validateContainment(projectRoot, claimsPath);
    validateContainment(projectRoot, mediaIndexPath);
    validateContainment(projectRoot, audioAnalysisPath);
    if (transcriptPath) validateContainment(projectRoot, transcriptPath);
    validateContainment(projectRoot, planPathArtifact);

    // Assemble editorial plan from artifacts
    const { createEditorialPlanFromArtifacts } = await import("./editorial.mjs");
    const plan = await createEditorialPlanFromArtifacts(
      {
        briefPath,
        claimsPath,
        mediaIndexPath,
        audioAnalysisPath,
        transcriptPath,
        planPath: planPathArtifact,
        config,
        genreId: flags.genreId,
        durationSeconds: flags.durationSeconds,
        frameRate: flags.frameRate,
        projectRoot
      },
      globalFlags.dryRun === true
    );

    // Register in manifest (idempotent for same path; resolve may re-run)
    await registerArtifact(globalFlags, projectRoot, config, "editorial-plan", "main", planPathArtifact);

    return {
      success: true,
      action: "editorial create",
      planPath: planPathArtifact,
      status: plan.status,
      projectId: plan.projectReference?.projectId || null,
      shotsCount: plan.shots?.length || 0,
      sourcesCount: plan.sources?.length || 0,
      rejectionsCount: plan.rejections?.length || 0,
      continuityCount: plan.continuity?.length || 0,
      mode: "artifacts",
      dryRun: globalFlags.dryRun === true,
    };
  }

  // Mode 1: Create from JSON input (original behavior)
  if (!flags.input) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--input is required (or use artifact mode with --brief, --claims, --media-index, --audio-analysis)");
  }
  if (!flags.planPath) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--plan-path is required");
  }

  const planPathJson = isAbsolute(flags.planPath) ? resolve(flags.planPath) : join(projectRoot, flags.planPath);

  // Validate plan path is within project root
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, planPathJson);

  // Read input
  let input;
  if (flags.input === "-") {
    const { readFile } = await import("node:fs/promises");
    const stdin = await readFile(0, "utf8");
    input = JSON.parse(stdin);
  } else {
    const inputPath = isAbsolute(flags.input) ? resolve(flags.input) : join(projectRoot, flags.input);
    input = await readJSON(inputPath);
  }

  // Generate deterministic timestamp from seed
  const seed = globalFlags.seed || config?.seed || "default-seed";
  const timestamp = generateDeterministicTimestamp(seed);

  // Ensure timestamp is in the plan if not present
  if (!input.createdAt) {
    input.createdAt = timestamp;
  }

  const plan = await createEditorialPlan(input, planPathJson, globalFlags.dryRun === true);

  return {
    success: true,
    action: "editorial create",
    planPath: planPathJson,
    status: plan.status,
    projectId: plan.projectReference?.projectId || null,
    shotsCount: plan.shots?.length || 0,
    mode: "json",
    dryRun: globalFlags.dryRun === true,
  };
}

/**
 * Handles the editorial validate subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleEditorialValidate(globalFlags, subcommandArgs) {
  const flags = parseEditorialFlags(subcommandArgs);

  if (flags.help) {
    return { help: "editorial validate" };
  }

  // Validate required flags
  if (!flags.planPath) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--plan-path is required");
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const planPath = isAbsolute(flags.planPath) ? resolve(flags.planPath) : join(projectRoot, flags.planPath);

  // Validate paths are within project root
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, planPath);

  let mediaIndexPath = null;
  let audioAnalysisPath = null;

  if (flags.mediaIndex) {
    mediaIndexPath = isAbsolute(flags.mediaIndex) ? resolve(flags.mediaIndex) : join(projectRoot, flags.mediaIndex);
    validateContainment(projectRoot, mediaIndexPath);
  }

  if (flags.audioAnalysis) {
    audioAnalysisPath = isAbsolute(flags.audioAnalysis) ? resolve(flags.audioAnalysis) : join(projectRoot, flags.audioAnalysis);
    validateContainment(projectRoot, audioAnalysisPath);
  }

  const validation = await validateEditorialPlanFull(planPath, {
    mediaIndexPath,
    audioAnalysisPath
  });

  return {
    success: validation.valid,
    action: "editorial validate",
    planPath,
    valid: validation.valid,
    errors: validation.errors,
    status: validation.plan?.status || null,
    shotsCount: validation.plan?.shots?.length || 0,
    sourcesCount: validation.plan?.sources?.length || 0,
    rejectionsCount: validation.plan?.rejections?.length || 0,
    continuityCount: validation.plan?.continuity?.length || 0,
  };
}

/**
 * Handles the editorial resolve subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
async function handleEditorialResolve(globalFlags, subcommandArgs) {
  const flags = parseEditorialFlags(subcommandArgs);

  if (flags.help) {
    return { help: "editorial resolve" };
  }

  // Validate required flags
  if (!flags.planPath) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--plan-path is required");
  }
  if (!flags.mediaIndex) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--media-index is required");
  }
  if (!flags.audioAnalysis) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--audio-analysis is required");
  }

  const config = await loadConfig(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const planPath = isAbsolute(flags.planPath) ? resolve(flags.planPath) : join(projectRoot, flags.planPath);
  const mediaIndexPath = isAbsolute(flags.mediaIndex) ? resolve(flags.mediaIndex) : join(projectRoot, flags.mediaIndex);
  const audioAnalysisPath = isAbsolute(flags.audioAnalysis) ? resolve(flags.audioAnalysis) : join(projectRoot, flags.audioAnalysis);

  // Validate paths are within project root
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, planPath);
  validateContainment(projectRoot, mediaIndexPath);
  validateContainment(projectRoot, audioAnalysisPath);

  // Full validation with cross-references
  const validation = await validateEditorialPlanFull(planPath, {
    mediaIndexPath,
    audioAnalysisPath
  });

  if (!validation.valid) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `EditorialPlan validation failed: ${validation.errors.join("; ")}`);
  }

  // D5 (Phase 5.2): resolve runs the authoritative production QA over the
  // same artefacts (brief/claims optional flags). Structural resolution is
  // necessary but never sufficient: a plan asserting "ready" may only
  // register and exit 0 when QA recomputes ready/ready-with-warnings.
  // Non-ready plans register as artefacts (existence only) with the QA
  // readiness labelled — registration never implies QA approval.
  const declaredGenre = validation.plan.projectReference?.genreProfileId;
  try {
    const { getGenreProfile } = await import("../genre/registry.mjs");
    await getGenreProfile(declaredGenre);
  } catch (e) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `EditorialPlan genre "${declaredGenre}" is not a registered genre: ${e.message}`);
  }
  const resolveBriefPath = flags.brief ? (isAbsolute(flags.brief) ? resolve(flags.brief) : join(projectRoot, flags.brief)) : undefined;
  const resolveClaimsPath = flags.claims ? (isAbsolute(flags.claims) ? resolve(flags.claims) : join(projectRoot, flags.claims)) : undefined;
  if (resolveBriefPath) validateContainment(projectRoot, resolveBriefPath);
  if (resolveClaimsPath) validateContainment(projectRoot, resolveClaimsPath);
  const { runProductionQA } = await import("../qa/production.mjs");
  const qaReport = await runProductionQA({
    projectRoot,
    planPath,
    mediaIndexPath,
    audioAnalysisPath,
    briefPath: resolveBriefPath,
    claimsPath: resolveClaimsPath,
    manifestPath: resolveManifestPath(globalFlags.manifest, projectRoot)
  });
  if (validation.plan.status === "ready" && qaReport.readiness === "blocked") {
    throw createError(ERROR_CODES.INVALID_ARGUMENT,
      `EditorialPlan asserts status ready but authoritative QA readiness is blocked (${qaReport.summary.errors} errors); refusing to register as ready. Run \`qa run\` for findings.`,
      { qaReadiness: qaReport.readiness, qaSummary: qaReport.summary });
  }

  // Register in manifest (idempotent for same path — editorial create may
  // already have registered this plan)
  await registerArtifact(globalFlags, projectRoot, config, "editorial-plan", "main", planPath);

  return {
    success: true,
    action: "editorial resolve",
    planPath,
    mediaIndexId: validation.plan.projectReference?.mediaIndexId || null,
    audioAnalysisId: validation.plan.projectReference?.audioAnalysisId || null,
    planStatus: validation.plan.status,
    readiness: qaReport.readiness,
    readinessNote: qaReport.readiness === "blocked"
      ? "structural resolution succeeded; production readiness is blocked per authoritative QA (see qa run report) — manifest registration records existence only"
      : "authoritative QA readiness via computeReadiness (scripts/qa/production.mjs)",
    shotsCount: validation.plan.shots?.length || 0,
    sourcesCount: validation.plan.sources?.length || 0,
    dryRun: globalFlags.dryRun === true,
  };
}

/**
 * Main dispatch function.
 * @param {string[]} argv - process.argv.slice(2)
 * @returns {Promise<void>}
 */
export async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (e) {
    if (e.code) {
      console.error(formatError(e.code, e.message));
      process.exit(1);
    }
    console.error(formatError(ERROR_CODES.INVALID_ARGUMENT, e.message));
    process.exit(1);
  }

  const { globalFlags, subcommand, subcommandArgs } = parsed;

  // Handle global help
  if (globalFlags.help) {
    console.log(printHelp());
    process.exit(0);
  }

  // Handle subcommand help
  if (subcommand && (subcommandArgs.includes("--help") || subcommandArgs.includes("-h"))) {
    let helpSubcommand = subcommand;
    if (subcommand === "manifest" && subcommandArgs.length > 0) {
      helpSubcommand = `manifest ${subcommandArgs[0]}`;
    } else if (subcommand === "brief" && subcommandArgs.length > 0) {
      helpSubcommand = `brief ${subcommandArgs[0]}`;
    } else if (subcommand === "claims" && subcommandArgs.length > 0) {
      helpSubcommand = `claims ${subcommandArgs[0]}`;
    } else if (subcommand === "analyze" && subcommandArgs.length > 0) {
      helpSubcommand = `analyze ${subcommandArgs[0]}`;
    } else if (subcommand === "editorial" && subcommandArgs.length > 0) {
      helpSubcommand = `editorial ${subcommandArgs[0]}`;
    } else if (subcommand === "genre" && subcommandArgs.length > 0 && !subcommandArgs[0].startsWith("-")) {
      helpSubcommand = `genre ${subcommandArgs[0]}`;
    } else if (subcommand === "qa" && subcommandArgs.length > 0 && !subcommandArgs[0].startsWith("-")) {
      helpSubcommand = `qa ${subcommandArgs[0]}`;
    }
    if ((subcommand === "inspect" || subcommand === "revision") && subcommandArgs.length > 0 && !subcommandArgs[0].startsWith("-")) {
      helpSubcommand = `${subcommand} ${subcommandArgs[0]}`;
    }
    if (subcommand === "hardware" && subcommandArgs.length > 0 && !subcommandArgs[0].startsWith("-")) {
      helpSubcommand = `hardware ${subcommandArgs[0]}`;
    }
    console.log(printHelp(helpSubcommand));
    process.exit(0);
  }

  // Validate subcommand
  if (!subcommand) {
    console.error(formatError(ERROR_CODES.MISSING_REQUIRED, "No subcommand provided. Run with --help for usage."));
    process.exit(1);
  }

  let result;
  try {
    switch (subcommand) {
      case "init":
        result = await handleInit(globalFlags, subcommandArgs);
        break;
      case "manifest":
        if (!subcommandArgs.length) {
          throw createError(ERROR_CODES.MISSING_REQUIRED, "manifest requires a subcommand: add or resolve");
        }
        const manifestAction = subcommandArgs[0];
        if (manifestAction === "add") {
          result = await handleManifestAdd(globalFlags, subcommandArgs.slice(1));
        } else if (manifestAction === "resolve") {
          result = await handleManifestResolve(globalFlags, subcommandArgs.slice(1));
        } else {
          throw createError(ERROR_CODES.INVALID_SUBCOMMAND, `Unknown manifest subcommand: ${manifestAction}. Valid: add, resolve`);
        }
        break;
      case "brief":
        if (!subcommandArgs.length) {
          throw createError(ERROR_CODES.MISSING_REQUIRED, "brief requires a subcommand: create or validate");
        }
        const briefAction = subcommandArgs[0];
        if (briefAction === "create") {
          result = await handleBriefCreate(globalFlags, subcommandArgs.slice(1));
        } else if (briefAction === "validate") {
          result = await handleBriefValidate(globalFlags, subcommandArgs.slice(1));
        } else {
          throw createError(ERROR_CODES.INVALID_SUBCOMMAND, `Unknown brief subcommand: ${briefAction}. Valid: create, validate`);
        }
        break;
      case "claims":
        if (!subcommandArgs.length) {
          throw createError(ERROR_CODES.MISSING_REQUIRED, "claims requires a subcommand: create, validate, or resolve");
        }
        const claimsAction = subcommandArgs[0];
        if (claimsAction === "create") {
          result = await handleClaimsCreate(globalFlags, subcommandArgs.slice(1));
        } else if (claimsAction === "validate") {
          result = await handleClaimsValidate(globalFlags, subcommandArgs.slice(1));
        } else if (claimsAction === "resolve") {
          result = await handleClaimsResolve(globalFlags, subcommandArgs.slice(1));
        } else {
          throw createError(ERROR_CODES.INVALID_SUBCOMMAND, `Unknown claims subcommand: ${claimsAction}. Valid: create, validate, resolve`);
        }
        break;
      case "analyze":
        if (!subcommandArgs.length) {
          throw createError(ERROR_CODES.MISSING_REQUIRED, "analyze requires a subcommand: probe, scenes, or audio");
        }
        const analyzeAction = subcommandArgs[0];
        if (analyzeAction === "probe") {
          result = await handleAnalyzeProbe(globalFlags, subcommandArgs.slice(1));
        } else if (analyzeAction === "scenes") {
          result = await handleAnalyzeScenes(globalFlags, subcommandArgs.slice(1));
        } else if (analyzeAction === "audio") {
          result = await handleAnalyzeAudio(globalFlags, subcommandArgs.slice(1));
        } else {
          throw createError(ERROR_CODES.INVALID_SUBCOMMAND, `Unknown analyze subcommand: ${analyzeAction}. Valid: probe, scenes, audio`);
        }
        break;
      case "editorial":
        if (!subcommandArgs.length) {
          throw createError(ERROR_CODES.MISSING_REQUIRED, "editorial requires a subcommand: create, validate, or resolve");
        }
        const editorialAction = subcommandArgs[0];
        if (editorialAction === "create") {
          result = await handleEditorialCreate(globalFlags, subcommandArgs.slice(1));
        } else if (editorialAction === "validate") {
          result = await handleEditorialValidate(globalFlags, subcommandArgs.slice(1));
        } else if (editorialAction === "resolve") {
          result = await handleEditorialResolve(globalFlags, subcommandArgs.slice(1));
        } else {
          throw createError(ERROR_CODES.INVALID_SUBCOMMAND, `Unknown editorial subcommand: ${editorialAction}. Valid: create, validate, resolve`);
        }
        break;
      case "genre":
        if (!subcommandArgs.length) {
          throw createError(ERROR_CODES.MISSING_REQUIRED, "genre requires a subcommand: list, show, validate, resolve, or recommend");
        }
        const genreAction = subcommandArgs[0];
        if (genreAction === "list") {
          result = await handleGenreList(globalFlags, subcommandArgs.slice(1));
        } else if (genreAction === "show") {
          result = await handleGenreShow(globalFlags, subcommandArgs.slice(1));
        } else if (genreAction === "validate") {
          result = await handleGenreValidate(globalFlags, subcommandArgs.slice(1));
        } else if (genreAction === "resolve") {
          result = await handleGenreResolve(globalFlags, subcommandArgs.slice(1));
        } else if (genreAction === "recommend") {
          result = await handleGenreRecommend(globalFlags, subcommandArgs.slice(1));
        } else {
          throw createError(ERROR_CODES.INVALID_SUBCOMMAND, `Unknown genre subcommand: ${genreAction}. Valid: list, show, validate, resolve, recommend`);
        }
        break;
      case "qa":
        if (!subcommandArgs.length) {
          throw createError(ERROR_CODES.MISSING_REQUIRED, "qa requires a subcommand: run or freshness");
        }
        if (subcommandArgs[0] === "run") {
          result = await handleQaRun(globalFlags, subcommandArgs.slice(1));
        } else if (subcommandArgs[0] === "freshness") {
          result = await handleQaFreshness(globalFlags, subcommandArgs.slice(1));
        } else {
          throw createError(ERROR_CODES.INVALID_SUBCOMMAND, `Unknown qa subcommand: ${subcommandArgs[0]}. Valid: run, freshness`);
        }
        break;
      case "inspect":
        if (!subcommandArgs.length) {
          throw createError(ERROR_CODES.MISSING_REQUIRED, "inspect requires a subcommand: run, validate, or resolve");
        }
        if (subcommandArgs[0] === "run") {
          result = await handleInspectRun(globalFlags, subcommandArgs.slice(1));
        } else if (subcommandArgs[0] === "validate") {
          result = await handleInspectValidate(globalFlags, subcommandArgs.slice(1));
        } else if (subcommandArgs[0] === "resolve") {
          result = await handleInspectResolve(globalFlags, subcommandArgs.slice(1));
        } else {
          throw createError(ERROR_CODES.INVALID_SUBCOMMAND, `Unknown inspect subcommand: ${subcommandArgs[0]}. Valid: run, validate, resolve`);
        }
        break;
      case "revision":
        if (!subcommandArgs.length) {
          throw createError(ERROR_CODES.MISSING_REQUIRED, "revision requires a subcommand: plan, validate, feedback, or check");
        }
        if (subcommandArgs[0] === "plan") {
          result = await handleRevisionPlan(globalFlags, subcommandArgs.slice(1));
        } else if (subcommandArgs[0] === "validate") {
          result = await handleRevisionValidate(globalFlags, subcommandArgs.slice(1));
        } else if (subcommandArgs[0] === "feedback") {
          result = await handleRevisionFeedback(globalFlags, subcommandArgs.slice(1));
        } else if (subcommandArgs[0] === "check") {
          result = await handleRevisionCheck(globalFlags, subcommandArgs.slice(1));
        } else {
          throw createError(ERROR_CODES.INVALID_SUBCOMMAND, `Unknown revision subcommand: ${subcommandArgs[0]}. Valid: plan, validate, feedback, check`);
        }
        break;
      case "hardware":
        if (!subcommandArgs.length) {
          throw createError(ERROR_CODES.MISSING_REQUIRED, "hardware requires a subcommand: detect, verify, profile, or benchmark");
        }
        if (subcommandArgs[0] === "detect") {
          result = await handleHardwareDetect(globalFlags, subcommandArgs.slice(1));
        } else if (subcommandArgs[0] === "verify") {
          result = await handleHardwareVerify(globalFlags, subcommandArgs.slice(1));
        } else if (subcommandArgs[0] === "profile") {
          result = await handleHardwareProfile(globalFlags, subcommandArgs.slice(1));
        } else if (subcommandArgs[0] === "benchmark") {
          result = await handleHardwareBenchmark(globalFlags, subcommandArgs.slice(1));
        } else {
          throw createError(ERROR_CODES.INVALID_SUBCOMMAND, `Unknown hardware subcommand: ${subcommandArgs[0]}. Valid: detect, verify, profile, benchmark`);
        }
        break;
      default:
        throw createError(ERROR_CODES.INVALID_SUBCOMMAND, `Unknown subcommand: ${subcommand}. Valid: init, manifest, brief, claims, analyze, editorial, genre, qa, inspect, revision, hardware`);
    }
  } catch (e) {
    if (e.code) {
      console.error(formatError(e.code, e.message, e.details));
      process.exit(1);
    }
    console.error(formatError(ERROR_CODES.INVALID_ARGUMENT, e.message));
    process.exit(1);
  }

  // Handle subcommand help responses
  if (result?.help) {
    console.log(printHelp(result.help));
    process.exit(0);
  }

  // QA: report always printed; exit 1 when readiness is blocked
  // (evaluation completed ≠ production passed).
  if (subcommand === "qa") {
    console.log(JSON.stringify(result));
    process.exit(result.readiness === "blocked" || result.fresh === false ? 1 : 0);
  }

  // Inspection: evaluation completed != passed. Exit 1 on fail/blocked.
  if (subcommand === "inspect" && result?.renderInspectionSchemaVersion) {
    console.log(JSON.stringify(result));
    process.exit(result.overallStatus === "fail" || result.overallStatus === "blocked" ? 1 : 0);
  }
  // Revision check: exit 0 only when the revision is complete.
  if (subcommand === "revision" && result?.action === "revision check") {
    console.log(JSON.stringify(result));
    process.exit(result.complete ? 0 : 1);
  }

  // Output success result to stdout
  console.log(JSON.stringify(result));
  process.exit(0);
}

// CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch(e => {
    console.error(formatError(ERROR_CODES.INVALID_ARGUMENT, e.message));
    process.exit(1);
  });
}