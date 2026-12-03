-- The MCP servers switched on for a Project (`mcp` module), and the servers a Run had when it
-- started or was last followed up, with what is known of their reachability. Additive.
-- Rollback: DROP TABLE "project_mcp_servers"; ALTER TABLE "runs" DROP COLUMN "mcp_servers".

-- CreateTable
CREATE TABLE "project_mcp_servers" (
    "project_id" UUID NOT NULL,
    "server_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "project_mcp_servers_pkey" PRIMARY KEY ("project_id","server_id")
);

-- CreateIndex
CREATE INDEX "project_mcp_servers_server_id_idx" ON "project_mcp_servers"("server_id");

-- AddForeignKey: switched off with the Project, and with the server's removal.
ALTER TABLE "project_mcp_servers" ADD CONSTRAINT "project_mcp_servers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "project_mcp_servers" ADD CONSTRAINT "project_mcp_servers_server_id_fkey" FOREIGN KEY ("server_id") REFERENCES "mcp_servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "runs" ADD COLUMN     "mcp_servers" JSONB NOT NULL DEFAULT '[]';

-- Prisma cannot express CHECK constraints: added by hand.
ALTER TABLE "runs" ADD CONSTRAINT "runs_mcp_servers_check" CHECK (jsonb_typeof("mcp_servers") = 'array');
