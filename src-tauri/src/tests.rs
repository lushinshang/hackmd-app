use super::*;
use std::sync::atomic::{AtomicUsize, Ordering};

struct TestDir(PathBuf);

impl TestDir {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "hackmd-test-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&dir).unwrap();
        Self(dir.canonicalize().unwrap())
    }
}

impl Drop for TestDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn selected_file_does_not_grant_its_directory() {
    let dir = TestDir::new();
    let scope = AuthorizedScope::default();
    let doc = dir.0.join("筆記.md");
    fs::write(&doc, "# 測試").unwrap();
    assert!(scope.markdown(&doc).is_err());
    assert_eq!(scope.open_selected(&doc).unwrap().content, "# 測試");
    scope.markdown(&doc).unwrap();
    assert!(scope.workspace(&dir.0).is_err());
    assert!(scope.markdown(&dir.0.join("other.md")).is_err());
    assert!(scope
        .image_path(&doc, Path::new("other.png"), false)
        .is_err());
    let image = Path::new("assets/photo.png");
    let target = scope.image_path(&doc, image, true).unwrap();
    write_new(&target, b"abc").unwrap();
    assert!(write_new(&target, b"def").is_err());
    assert_eq!(
        read_limited(&scope.image_path(&doc, image, false).unwrap(), "圖片").unwrap(),
        b"abc"
    );
    let saved = dir.0.join("另存.md");
    scope.save_selected(&saved, "a").unwrap();
    scope.markdown(&saved).unwrap();
    assert!(write_new(&saved, b"b").is_err());
    assert_eq!(fs::read_to_string(&saved).unwrap(), "a");
}

#[test]
fn workspace_checks_components_and_image_locations() {
    let dir = TestDir::new();
    let root = dir.0.join("notes");
    fs::create_dir_all(root.join("sub")).unwrap();
    let scope = AuthorizedScope::default();
    scope.state().unwrap().roots.insert(root.clone());
    scope.workspace(&root).unwrap();
    let doc = root.join("sub/note.md");
    scope.markdown(&doc).unwrap();
    write_markdown(&doc, "正文").unwrap();
    assert!(scope.markdown(&root.join("../other.md")).is_err());
    assert!(scope.markdown(&dir.0.join("notes-copy/test.md")).is_err());
    assert!(scope.markdown(&root.join("other.html")).is_err());
    scope
        .image_path(&doc, Path::new("photo.png"), false)
        .unwrap();
    for invalid in [
        "../photo.png",
        "/photo.png",
        "assets/../../photo.png",
        "assets/test.svg",
    ] {
        assert!(scope.image_path(&doc, Path::new(invalid), false).is_err());
    }
}

#[cfg(unix)]
#[test]
fn symlinks_are_skipped_even_when_dangling_or_replacing_an_authorized_path() {
    use std::os::unix::fs::symlink;
    let dir = TestDir::new();
    let root = dir.0.join("notes");
    fs::create_dir(&root).unwrap();
    let scope = AuthorizedScope::default();
    scope.state().unwrap().roots.insert(root.clone());
    let doc = root.join("note.md");
    fs::write(&doc, "筆記").unwrap();
    fs::write(dir.0.join("outside.md"), "外部").unwrap();
    symlink(&dir.0, root.join("sub")).unwrap();
    symlink(&dir.0, root.join("assets")).unwrap();
    symlink(dir.0.join("outside.md"), root.join("file.md")).unwrap();
    symlink(dir.0.join("missing.md"), root.join("dangling.md")).unwrap();
    for rel in ["file.md", "dangling.md", "sub/new.md"] {
        assert!(scope.markdown(&root.join(rel)).is_err());
    }
    for create in [false, true] {
        assert!(scope
            .image_path(&doc, Path::new("assets/a.png"), create)
            .is_err());
    }
    let mut files = Vec::new();
    collect_markdown_files(&root, &root, 0, &mut files);
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].name, "note.md");
    fs::rename(&root, dir.0.join("moved")).unwrap();
    symlink(&dir.0, &root).unwrap();
    assert!(scope.workspace(&root).is_err());
    assert!(scope.markdown(&doc).is_err());
}

#[test]
fn bounded_reads_and_writes_preserve_existing_data() {
    let dir = TestDir::new();
    let path = dir.0.join("large.md");
    let scope = AuthorizedScope::default();
    let file = fs::File::create(&path).unwrap();
    file.set_len(MAX_BYTES + 1).unwrap();
    assert!(scope.open_selected(&path).unwrap_err().contains("10 MB"));
    assert!(scope.markdown(&path).is_err());
    assert!(read_limited(&path, "圖片").unwrap_err().contains("10 MB"));
    assert!(write_markdown(&path, &"字".repeat(MAX_BYTES as usize / 3 + 1)).is_err());
    assert_eq!(file.metadata().unwrap().len(), MAX_BYTES + 1);
    assert!(check_size(MAX_BYTES, "圖片").is_ok());
}

#[test]
fn scan_limits_apply_to_the_whole_tree() {
    let dir = TestDir::new();
    let mut nested = dir.0.clone();
    for _ in 0..MAX_DEPTH {
        nested.push("sub");
    }
    fs::create_dir_all(nested.join("deep")).unwrap();
    fs::write(nested.join("ok.md"), "").unwrap();
    fs::write(nested.join("deep/skip.md"), "").unwrap();
    let mut files = Vec::new();
    collect_markdown_files(&dir.0, &dir.0, 0, &mut files);
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].name, "ok.md");
    files.resize(MAX_FILES - 1, files[0].clone());
    fs::write(dir.0.join("another.md"), "").unwrap();
    collect_markdown_files(&dir.0, &dir.0, 0, &mut files);
    assert_eq!(files.len(), MAX_FILES);
}
