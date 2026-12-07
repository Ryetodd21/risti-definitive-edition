"use client";

import type {
  CinemaTemplateConfig,
  DesignTemplateConfig,
  LabType,
  NetworkTemplateConfig,
  ProgrammingTemplateConfig,
} from "@/lib/elearning-types";
import CinemaStudioLab from "./CinemaStudioLab";
import DesignWorkspaceLab from "./DesignWorkspaceLab";
import NetworkPacketLab from "./NetworkPacketLab";
import ProgrammingSandboxLab from "./ProgrammingSandboxLab";

export default function LabHost({
  labType,
  materiId,
  token,
  templateConfig,
  initialPayload,
  initialTool,
  initialDesignUrl,
  initialLampiranId,
  onLabPayloadChange,
  onDesignStateChange,
}: {
  labType: LabType;
  materiId: number;
  token: string;
  templateConfig: Record<string, unknown>;
  initialPayload?: Record<string, unknown>;
  initialTool?: string;
  initialDesignUrl?: string;
  initialLampiranId?: number | null;
  onLabPayloadChange: (payload: Record<string, unknown>) => void;
  onDesignStateChange: (next: {
    lab_payload: Record<string, unknown>;
    selected_tool: string;
    design_url: string;
    lampiran_file_id: number | null;
  }) => void;
}) {
  if (labType === "network") {
    return (
      <NetworkPacketLab
        template={templateConfig as NetworkTemplateConfig}
        initialPayload={initialPayload}
        onChange={onLabPayloadChange}
      />
    );
  }
  if (labType === "cinema") {
    return (
      <CinemaStudioLab
        template={templateConfig as CinemaTemplateConfig}
        initialPayload={initialPayload}
        onChange={onLabPayloadChange}
      />
    );
  }
  if (labType === "programming") {
    return (
      <ProgrammingSandboxLab
        template={templateConfig as ProgrammingTemplateConfig}
        initialPayload={initialPayload}
        onChange={onLabPayloadChange}
      />
    );
  }
  return (
    <DesignWorkspaceLab
      materiId={materiId}
      token={token}
      template={templateConfig as DesignTemplateConfig}
      initialPayload={initialPayload}
      initialTool={initialTool}
      initialDesignUrl={initialDesignUrl}
      initialLampiranId={initialLampiranId}
      onStateChange={onDesignStateChange}
    />
  );
}
