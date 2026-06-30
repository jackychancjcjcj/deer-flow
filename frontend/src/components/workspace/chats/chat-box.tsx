import { FilesIcon, NetworkIcon, XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GroupImperativeHandle } from "react-resizable-panels";

import { ConversationEmptyState } from "@/components/ai-elements/conversation";
import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import {
  extractGraphTraceArtifacts,
  isGraphTraceArtifact,
  type GraphTraceArtifactItem,
} from "@/core/graph-trace/utils";
import { env } from "@/env";
import { cn } from "@/lib/utils";

import {
  ArtifactFileDetail,
  ArtifactFileList,
  useArtifacts,
} from "../artifacts";
import { useThread } from "../messages/context";

const CLOSE_MODE = { chat: 100, artifacts: 0 };
const OPEN_MODE = { chat: 60, artifacts: 40 };
const GraphTracePanel = dynamic(
  () => import("../graph-trace").then((module) => module.GraphTracePanel),
  { ssr: false },
);

const ChatBox: React.FC<{ children: React.ReactNode; threadId: string }> = ({
  children,
  threadId,
}) => {
  const { thread } = useThread();
  const pathname = usePathname();
  const threadIdRef = useRef(threadId);
  const layoutRef = useRef<GroupImperativeHandle>(null);

  const {
    artifacts,
    open: artifactsOpen,
    setOpen: setArtifactsOpen,
    setArtifacts,
    select: selectArtifact,
    deselect,
    selectedArtifact,
  } = useArtifacts();

  const [autoSelectFirstArtifact, setAutoSelectFirstArtifact] = useState(true);
  const fileArtifacts = useMemo(
    () => thread.values.artifacts ?? [],
    [thread.values.artifacts],
  );
  const graphTraceArtifacts = useMemo(
    () => extractGraphTraceArtifacts(thread.values.messages ?? []),
    [thread.values.messages],
  );
  const hasArtifactChoices =
    fileArtifacts.length > 0 || graphTraceArtifacts.length > 0;

  useEffect(() => {
    if (threadIdRef.current !== threadId) {
      threadIdRef.current = threadId;
      deselect();
    }

    const sameArtifacts =
      artifacts.length === fileArtifacts.length &&
      artifacts.every((artifact, index) => artifact === fileArtifacts[index]);
    if (!sameArtifacts) {
      setArtifacts(fileArtifacts);
    }

    // DO NOT automatically deselect the artifact when switching threads, because the artifacts auto discovering is not work now.
    // if (
    //   selectedArtifact &&
    //   !thread.values.artifacts?.includes(selectedArtifact)
    // ) {
    //   deselect();
    // }

    if (
      env.NEXT_PUBLIC_STATIC_WEBSITE_ONLY === "true" &&
      autoSelectFirstArtifact
    ) {
      if (fileArtifacts.length > 0) {
        setAutoSelectFirstArtifact(false);
        selectArtifact(fileArtifacts[0]!);
      }
    }
  }, [
    threadId,
    autoSelectFirstArtifact,
    artifacts,
    deselect,
    selectArtifact,
    selectedArtifact,
    setArtifacts,
    fileArtifacts,
  ]);

  const artifactPanelOpen = useMemo(() => {
    const hasSelectedGraphTrace = isGraphTraceArtifact(selectedArtifact);
    if (env.NEXT_PUBLIC_STATIC_WEBSITE_ONLY === "true") {
      return (
        artifactsOpen &&
        ((artifacts?.length ?? 0) > 0 ||
          graphTraceArtifacts.length > 0 ||
          hasSelectedGraphTrace)
      );
    }
    return artifactsOpen;
  }, [artifactsOpen, artifacts, graphTraceArtifacts.length, selectedArtifact]);

  const resizableIdBase = useMemo(() => {
    return pathname.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  }, [pathname]);

  useEffect(() => {
    if (layoutRef.current) {
      if (artifactPanelOpen) {
        layoutRef.current.setLayout(OPEN_MODE);
      } else {
        layoutRef.current.setLayout(CLOSE_MODE);
      }
    }
  }, [artifactPanelOpen]);

  return (
    <ResizablePanelGroup
      id={`${resizableIdBase}-panels`}
      orientation="horizontal"
      defaultLayout={{ chat: 100, artifacts: 0 }}
      groupRef={layoutRef}
    >
      <ResizablePanel className="relative" defaultSize={100} id="chat">
        {children}
      </ResizablePanel>
      <ResizableHandle
        id={`${resizableIdBase}-separator`}
        className={cn(
          "opacity-33 hover:opacity-100",
          !artifactPanelOpen && "pointer-events-none opacity-0",
        )}
      />
      <ResizablePanel
        className={cn(
          "transition-all duration-300 ease-in-out",
          !artifactsOpen && "opacity-0",
        )}
        id="artifacts"
      >
        <div
          className={cn(
            "h-full p-4 transition-transform duration-300 ease-in-out",
            artifactPanelOpen ? "translate-x-0" : "translate-x-full",
          )}
        >
          {selectedArtifact && isGraphTraceArtifact(selectedArtifact) ? (
            <GraphTracePanel
              className="size-full"
              artifact={selectedArtifact}
            />
          ) : selectedArtifact ? (
            <ArtifactFileDetail
              className="size-full"
              filepath={selectedArtifact}
              threadId={threadId}
            />
          ) : (
            <div className="relative flex size-full justify-center">
              <div className="absolute top-1 right-1 z-30">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => {
                    setArtifactsOpen(false);
                  }}
                >
                  <XIcon />
                </Button>
              </div>
              {!hasArtifactChoices ? (
                <ConversationEmptyState
                  icon={<FilesIcon />}
                  title="No artifact selected"
                  description="Artifacts and knowledge graph traces will appear here after the agent creates them."
                />
              ) : (
                <div className="flex size-full max-w-(--container-width-sm) flex-col justify-center p-4 pt-8">
                  <header className="shrink-0">
                    <h2 className="text-lg font-medium">Artifacts</h2>
                  </header>
                  <main className="min-h-0 grow">
                    <div className="flex flex-col gap-5 p-4 pt-8">
                      {graphTraceArtifacts.length > 0 && (
                        <GraphTraceArtifactList items={graphTraceArtifacts} />
                      )}
                      {fileArtifacts.length > 0 && (
                        <ArtifactFileList
                          className="max-w-(--container-width-sm)"
                          files={fileArtifacts}
                          threadId={threadId}
                        />
                      )}
                    </div>
                  </main>
                </div>
              )}
            </div>
          )}
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
};

function GraphTraceArtifactList({
  items,
}: {
  items: GraphTraceArtifactItem[];
}) {
  const { select, setOpen } = useArtifacts();

  return (
    <ul className="flex w-full flex-col gap-3">
      {items.map((item) => (
        <li key={item.artifact}>
          <button
            type="button"
            className="border-border bg-card text-card-foreground hover:bg-muted/60 flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors"
            onClick={() => {
              select(item.artifact);
              setOpen(true);
            }}
          >
            <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-md">
              <NetworkIcon className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                {item.title}
              </span>
              <span className="text-muted-foreground block truncate text-xs">
                {item.subtitle}
              </span>
            </span>
            <span className="text-muted-foreground shrink-0 text-xs">
              {item.result.graph_trace.nodes.length} /{" "}
              {item.result.graph_trace.edges.length}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export { ChatBox };
