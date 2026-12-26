import { getEmployeeChat, postEmployeeChat } from "@/features/employee/server/chat-api";

export const dynamic = "force-dynamic";

export const GET = getEmployeeChat;
export const POST = postEmployeeChat;
