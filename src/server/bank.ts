// The question bank as the server sees it. The list is explicit so that the build packs every file;
// a test fails if one is missing.
import type { Question } from '../game/types.ts';
import regions from '../data/topics.json' with { type: 'json' };
import arrays from '../data/questions/arrays.json' with { type: 'json' };
import asyncawait from '../data/questions/asyncawait.json' with { type: 'json' };
import classes from '../data/questions/classes.json' with { type: 'json' };
import closures from '../data/questions/closures.json' with { type: 'json' };
import destructuring from '../data/questions/destructuring.json' with { type: 'json' };
import dom from '../data/questions/dom.json' with { type: 'json' };
import errors from '../data/questions/errors.json' with { type: 'json' };
import eventloop from '../data/questions/eventloop.json' with { type: 'json' };
import functions from '../data/questions/functions.json' with { type: 'json' };
import iterators from '../data/questions/iterators.json' with { type: 'json' };
import mapset from '../data/questions/mapset.json' with { type: 'json' };
import modern from '../data/questions/modern.json' with { type: 'json' };
import modules from '../data/questions/modules.json' with { type: 'json' };
import numbers from '../data/questions/numbers.json' with { type: 'json' };
import objectmethods from '../data/questions/objectmethods.json' with { type: 'json' };
import objects from '../data/questions/objects.json' with { type: 'json' };
import operators from '../data/questions/operators.json' with { type: 'json' };
import patterns from '../data/questions/patterns.json' with { type: 'json' };
import performance from '../data/questions/performance.json' with { type: 'json' };
import promises from '../data/questions/promises.json' with { type: 'json' };
import prototypes from '../data/questions/prototypes.json' with { type: 'json' };
import regex from '../data/questions/regex.json' with { type: 'json' };
import scope from '../data/questions/scope.json' with { type: 'json' };
import security from '../data/questions/security.json' with { type: 'json' };
import strings from '../data/questions/strings.json' with { type: 'json' };
import thisKeyword from '../data/questions/this.json' with { type: 'json' };
import traps from '../data/questions/traps.json' with { type: 'json' };
import types from '../data/questions/types.json' with { type: 'json' };
import webapis from '../data/questions/webapis.json' with { type: 'json' };

export const BANK: Question[] = [
  arrays, asyncawait, classes, closures, destructuring, dom, errors, eventloop, functions, iterators, mapset,
  modern, modules, numbers, objectmethods, objects, operators, patterns, performance, promises, prototypes,
  regex, scope, security, strings, thisKeyword, traps, types, webapis,
].flat();
export const BY_ID = new Map(BANK.map((q) => [q.id, q]));
// What a rank is counted over.
export const COUNTED = { questions: BANK.map((q) => q.id), regions: regions.map((r) => r.id) };
