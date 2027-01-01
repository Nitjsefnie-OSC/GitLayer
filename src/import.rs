//! Brings the files of layers from another repository, without its history.
//!
//! The history would bring every old version of every file, and Git only joins it between repositories with the same object
//! format. So the last commit of each layer goes to a repository of its own, that lives only during the command, and from
//! there `git fast-export` and `git fast-import` pass the files to this one.

use std::collections::BTreeMap;

use crate::engine::{GitLayer, mixed_up};
use crate::git::{Git, Repo, myself, relay, running};
use crate::{Error, Result, fail, files};

/// The name of the temporary folder inside `.git`, before the number of the process.
const WORKSHOP: &str = "gitlayer-import-";

pub struct Imported {
    pub name: String,
    pub files: usize,
}

/// The full address: a path starts in the folder of the user, and the name of a remote is only known to this repository.
pub fn resolve(core: &GitLayer, address: &str) -> Result<String> {
    if address.starts_with('.') || address.contains(['/', '\\']) {
        let path = files::absolute(&core.repo.cwd, address);
        if files::exists(&path)? {
            return Ok(path);
        }
    }
    Ok(core.repo.git(["ls-remote", "--get-url", "--", address]).run()?.line())
}

/// The layers of the repository at this address, with their last commits.
pub fn available(core: &GitLayer, address: &str) -> Result<BTreeMap<String, String>> {
    let answer = core.repo.git(["ls-remote", "--", address, "refs/heads/layer/*"]).talking().attempt()?;
    if !answer.ok() {
        return fail(format!("Git could not read {address}. Give the address of the repository, as in git clone, and then the name of the layer."));
    }
    let text = answer.text();
    let found: BTreeMap<String, String> = text
        .lines()
        .filter_map(|line| line.split_once('\t'))
        .filter_map(|(commit, reference)| Some((reference.strip_prefix("refs/heads/layer/")?.to_owned(), commit.to_owned())))
        .collect();
    if found.is_empty() {
        return fail(format!("{address} has no layers: no branch there has a name such as layer/ai."));
    }
    Ok(found)
}

/// Creates each layer, here with the second name, from the files that the one with the first name has there. All or none.
pub fn import(core: &GitLayer, address: &str, there: &BTreeMap<String, String>, wanted: &[(String, String)]) -> Result<Vec<Imported>> {
    let repo = &core.repo;
    for (at, (_, name)) in wanted.iter().enumerate() {
        core.refuse_taken_name(name)?;
        if !repo.git(["check-ref-format", &format!("refs/heads/layer/{name}")]).attempt()?.ok() {
            return fail(format!("{name} cannot be the name of a layer, because Git does not accept layer/{name} as the name of a branch."));
        }
        if let Some((_, other)) = wanted[..at].iter().find(|(_, other)| other == name || mixed_up(other, name)) {
            return fail(format!("Git would mix layer/{other} with layer/{name}. Give another name to one of them."));
        }
    }
    let workshop = Workshop::new(repo);
    let theirs = if there.values().any(|commit| commit.len() == 64) { "sha256" } else { "sha1" };
    let mine = repo.git(["rev-parse", "--show-object-format"]).run()?.line();
    for (place, format) in [("there", theirs), ("here", mine.as_str())] {
        let path = files::join(&workshop.path, place);
        repo.git(["init", "--quiet", "--bare", "--template=", &format!("--object-format={format}"), &path]).run()?;
    }
    // By number, because names that differ only in capitals would be the same file on Windows.
    let branches: String = wanted.iter().enumerate().map(|(at, (from, _))| format!("+refs/heads/layer/{from}:refs/heads/{at}\n")).collect();
    let fetch = ["fetch", "--quiet", "--depth=1", "--no-tags", "--no-write-fetch-head", "--no-auto-maintenance", "--stdin", "--", address];
    if !workshop.there(&[], &fetch).talking().input(branches).attempt()?.ok() {
        return fail("Git could not bring the files. Nothing was imported.");
    }

    // One commit with a folder for each layer: whatever their own commits have, such as a signature, stays behind.
    let trees = (0..wanted.len())
        .map(|at| Ok(format!("040000 tree {}\t{at}\n", workshop.there(&[], &["rev-parse", &format!("refs/heads/{at}^{{tree}}")]).run()?.line())));
    let trees = trees.collect::<Result<String>>()?;
    let all = workshop.there(&[], &["mktree"]).input(trees).run()?.line();
    let brought = content(workshop.there(&[], &["ls-tree", "-r", "-l", "-z", &all]))?;
    if theirs != mine
        && let Some(module) = brought.iter().find(|file| file.mode == "160000")
    {
        return fail(format!(
            "Layer {} has a submodule, {}, and Git cannot bring one between a repository that uses SHA-1 and one that uses SHA-256. Nothing was imported.",
            wanted[module.layer].0, module.path
        ));
    }
    let settings = ["user.name=GitLayer", "user.email=gitlayer@localhost", "i18n.commitEncoding=UTF-8"];
    let commit = workshop.there(&settings, &["commit-tree", &all]).input("Files of the layers\n").run()?.line();
    workshop.there(&[], &["update-ref", ALL, &commit]).run()?;
    // With core.ignorecase, which is usual on Windows, README.md and readme.md would become one file.
    relay(workshop.there(&[], &["fast-export", "--use-done-feature", ALL]), workshop.here(&["core.ignorecase=false"], &["fast-import", "--quiet", "--done"]))?;
    let commit = workshop.here(&[], &["rev-parse", "--verify", ALL]).run()?.line();
    if content(repo.git(["ls-tree", "-r", "-l", "-z", &commit]))? != brought {
        return fail("Git did not bring the files as they are there. Nothing was imported.");
    }

    let mut done = Vec::new();
    let mut new = String::new();
    for (at, (_, name)) in wanted.iter().enumerate() {
        let files = brought.iter().filter(|file| file.layer == at).count();
        // A layer without files has no folder in that commit.
        let tree = if files == 0 { repo.git(["mktree"]).run()? } else { repo.git(["rev-parse", "--verify", &format!("{commit}:{at}")]).run()? };
        let commit = repo.git(["commit-tree", &tree.line()]).input(format!("Import Layer {name}\n")).run()?.line();
        new.push_str(&format!("create refs/heads/layer/{name} {commit}\n"));
        done.push(Imported { name: name.clone(), files });
    }
    repo.git(["update-ref", "-m", "git layer import", "--stdin"]).input(new).run()?;
    Ok(done)
}

/// The branch of the commit that has every layer.
const ALL: &str = "refs/heads/all";

/// A file of that commit. Not the identity of its content, which changes with the object format.
#[derive(PartialEq)]
struct File {
    layer: usize,
    path: String,
    mode: String,
    size: String,
}

/// The files that `git ls-tree -r -l -z` shows.
fn content(listing: Git) -> Result<Vec<File>> {
    let read = |line: &String| {
        let (about, path) = line.split_once('\t')?;
        let (layer, path) = path.split_once('/')?;
        let about: Vec<&str> = about.split_whitespace().collect();
        let [mode, _, _, size] = about[..] else { return None };
        Some(File { layer: layer.parse().ok()?, path: path.to_owned(), mode: mode.to_owned(), size: size.to_owned() })
    };
    listing.run()?.list().iter().map(|line| read(line).ok_or_else(|| Error(format!("Git gave an answer that GitLayer does not know: {line}")))).collect()
}

/// Removes what an import that was interrupted left.
pub fn clear(core: &GitLayer) -> Result<()> {
    let repo = &core.repo;
    for folder in files::subfolders(&repo.common_dir)? {
        if let Some(process) = folder.strip_prefix(WORKSHOP)
            && process.chars().all(|sign| sign.is_ascii_digit() || sign == '-')
            && !running(&process.replace('-', " "))
        {
            files::remove_folder(&files::join(&repo.common_dir, &folder));
        }
    }
    Ok(())
}

/// A folder with two repositories: one for what comes from there, and one that passes it on. The second one writes the objects
/// straight into this repository, and the rest, such as the report when Git fails, in the folder. Nothing of it stays.
struct Workshop<'a> {
    repo: &'a Repo,
    path: String,
}

impl<'a> Workshop<'a> {
    fn new(repo: &'a Repo) -> Self {
        Self { repo, path: files::join(&repo.common_dir, &format!("{WORKSHOP}{}", myself().replace(' ', "-"))) }
    }

    fn there(&self, config: &[&str], args: &[&str]) -> Git<'a> {
        self.git("there", config, args)
    }

    fn here(&self, config: &[&str], args: &[&str]) -> Git<'a> {
        self.git("here", config, args).objects(files::join(&self.repo.common_dir, "objects"))
    }

    fn git(&self, place: &str, config: &[&str], args: &[&str]) -> Git<'a> {
        let place = format!("--git-dir={}", files::join(&self.path, place));
        self.repo.git_with(config, std::iter::once(place.as_str()).chain(args.iter().copied()))
    }
}

impl Drop for Workshop<'_> {
    fn drop(&mut self) {
        files::remove_folder(&self.path);
    }
}
