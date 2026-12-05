import { keccak256, toBytes } from "viem";

/** Resolves a release tag to the commit it points at. */
export interface TagResolver {
  resolveTagCommit(repoFullName: string, tag: string): Promise<string>;
}

type FetchLike = typeof fetch;

interface GitRef {
  object: { type: string; sha: string };
}

const MAX_TAG_DEREFERENCES = 5;

/**
 * Resolves tags through the GitHub API.
 *
 * The webhook's `target_commitish` is a branch name or SHA the release was *created* from and
 * says nothing reliable about what the tag points at now, so it is never used. An annotated
 * tag points at a tag object, which is dereferenced until a commit is reached.
 */
export class GitHubTagResolver implements TagResolver {
  constructor(
    private readonly token?: string,
    private readonly fetchFn: FetchLike = fetch,
    private readonly baseUrl = "https://api.github.com",
  ) {}

  async resolveTagCommit(repoFullName: string, tag: string): Promise<string> {
    const encodedTag = tag.split("/").map(encodeURIComponent).join("/");
    let ref = await this.get<GitRef>(`/repos/${repoFullName}/git/ref/tags/${encodedTag}`);

    for (let i = 0; ref.object.type === "tag" && i < MAX_TAG_DEREFERENCES; ++i) {
      ref = await this.get<GitRef>(`/repos/${repoFullName}/git/tags/${ref.object.sha}`);
    }
    if (ref.object.type !== "commit") {
      throw new Error(`Tag ${tag} of ${repoFullName} does not resolve to a commit (${ref.object.type})`);
    }
    return ref.object.sha;
  }

  private async get<T>(path: string): Promise<T> {
    const response = await this.fetchFn(`${this.baseUrl}${path}`, {
      headers: {
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "kascade-relayer",
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
    });
    if (!response.ok) throw new Error(`GitHub API ${path} answered ${response.status}`);
    return (await response.json()) as T;
  }
}

/**
 * Stand-in for local demos, where the simulated repositories do not exist on GitHub.
 * Returns a stable fake SHA per repository and tag. Never used when DEMO_MODE is off.
 */
export class DemoTagResolver implements TagResolver {
  resolveTagCommit(repoFullName: string, tag: string): Promise<string> {
    return Promise.resolve(keccak256(toBytes(`${repoFullName}@${tag}`)).slice(2, 42));
  }
}
