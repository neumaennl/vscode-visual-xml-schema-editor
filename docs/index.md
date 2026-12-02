---
okf_version: "0.2"
---

# Overview

- [Architecture](architecture.md) - How the extension host, the webview and the shared code work together to provide a visual editor for XML Schema (XSD) files, what xmlbind-ts is responsible for and what the editor is, and the design decisions behind the command-based design.
- [ADR 001: Editor transition architecture](architecture/001-editor-transition.md) - The decision to turn the viewer into an editor whose webview sends commands that the extension host validates, executes and writes to the XSD file, with the roadmap and the deviations of the implementation from the design.
- [ADR 002: Legacy TypeScript decorators](architecture/002-legacy-decorators.md) - The decision to compile the decorators of the generated schema classes as TypeScript's legacy decorators instead of TC39 Stage 3 decorators, with the reasons, the consequences, the rejected alternatives and when to review it.
- [ADR 003: Validators check, executors assume](architecture/003-validators-check-executors-assume.md) - The decision that the validators check everything an executor relies on and the executors do not check it again, how an executor states what it assumes, why this is safe, the scenarios that were examined, and how a test keeps validators and executors in agreement.
- [ADR 004: XML Schema 1.0 first](architecture/004-xml-schema-1-0-first.md) - The decision to support XML Schema 1.0 now and XML Schema 1.1 later, the two conditions that keep the way to 1.1 open, how 1.1 could be added, the open question about validation, and when to review it.
- [ADR 005: Message protocol](architecture/005-message-protocol.md) - The decision to keep the messages from the webview as a union of requests, of which a schema edit is one, instead of sending schema commands directly, with the reasons, how requests that expect an answer will be matched to it, and when to review it.
- [ADR 006: Module structure](architecture/006-module-structure.md) - The decision how the code within the extension host, the webview and the shared code is split into layers, in which direction the layers may depend on each other, what belongs into the shared code and what it may rely on, how files are named, and how fallow checks the layers.
- [ADR 007: Diagram items reference their schema objects](architecture/007-diagram-items-reference-schema-objects.md) - The decision that the items of the diagram reference the schema objects they show instead of copying values from them, that the webview reads these objects through accessor modules, and that the properties panel only reads them, with the reasons, the consequences and when to review it.

# Working on the extension

- [Development guidelines](development-guidelines.md) - Rules for everyone who changes the extension - code size, code quality, formatting and ESLint, structure reviews, TypeScript and naming, VS Code and Node versions, TSDoc, tests, documentation and the knowledge bundle, issues, what to check before committing, and commits.
- [Build and packaging](build-and-packaging.md) - How the extension is built, run, linted, packaged and checked - the build outputs and tsconfig files, the npm scripts, the scripts in TypeScript, running it in VS Code, the VSIX and its check, the generated schema classes, dependencies and the Node version, ESLint, the checks for duplicated and unused code, for the layers and for repeated anonymous types, the formatting with Prettier, CI and the locked GitHub Actions, and planned changes.
- [Testing](testing.md) - How the extension is tested - running the tests and the type check, the five Vitest projects, mocks and helpers, conventions for tests, mocks, helper functions and helper classes, which tests to write for typical changes, coverage, CI, the smoke tests in the extension host with a mock webview, and how the current tests compare with the testing strategy of ADR 001.

# User experience

- [UX concept](ux-concept.md) - The interaction model of the editor - which surface adds, edits and deletes what, how facets work, and how the properties panel behaves - with a list of what the current editor does not implement yet.
- [Editor](editor.md) - The custom editor and the webview app - how the editor opens, the page layout, the app that wires palette, diagram and properties panel together, navigation, diagram settings, the palette and the properties panel tabs.

# Schema and edits

- [Schema model](schema-model.md) - The object model of an XSD file - classes generated from the XSD meta-schema, XML binding with xmlbind-ts, and the path-based IDs that identify schema nodes.
- [Drag and drop](drag-and-drop.md) - How a schema construct is dragged from the palette onto a diagram node - the responsibilities of palette, canvas, drag and drop and extension host, the event flow, which schema construct can be dropped on which node with which command, and the generated defaults.
- [Messaging](messaging.md) - The message protocol between the extension host and the webview - the messages in both directions and the order in which they arrive.
- [Commands](commands.md) - The edit commands - payload fields, the rules the validators enforce, what the executors change in the schema, and where the webview sends them.
- [Persistence](persistence.md) - How edits reach the XSD file - the command pipeline, the document edit, what serialization changes, undo and save, and how changes from outside reach the diagram.

# Diagram

- [Diagram rendering](diagram-rendering.md) - How the schema object becomes the SVG diagram - the build, layout and render steps, which schema constructs become which nodes, the layout rules, the notation, the interaction, and the origin in xsddiagram.

# Maintenance

- [Known issues](known-issues.md) - Problems found in the extension that are not fixed yet, with links to GitHub issues where they exist.

# Agent instructions

The folder `agent-instructions/` holds instructions for AI coding agents that [`AGENTS.md`](../AGENTS.md) refers to. They are plain files without front matter: they tell agents how to work, rather than describing the code, and are not part of the knowledge bundle.
