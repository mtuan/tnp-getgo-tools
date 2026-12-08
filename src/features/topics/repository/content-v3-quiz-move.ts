import { promises as fs } from "node:fs";
import path from "node:path";
import { assertContentV2Relationship, contentV2QuizSchema, contentV2TopicSchema } from "../domain/content-v2.js";
import { discoverContentV3Folders, writeContentV3Node } from "./content-v3-folder-discovery.js";

function relative(root: string, directory: string): string {
  return path.relative(root, directory).split(path.sep).join("/");
}

export async function moveContentV3Quiz(
  root: string,
  sourceTopicPath: string,
  quizId: string,
  destinationTopicPath: string,
): Promise<string> {
  const index = await discoverContentV3Folders(root);
  const sourceTopic = [...index.topics.values()].find(node => relative(root, node.directory) === sourceTopicPath);
  const destinationTopic = [...index.topics.values()].find(node => relative(root, node.directory) === destinationTopicPath);
  if (!sourceTopic) throw new Error("The source topic no longer exists.");
  if (!destinationTopic) throw new Error("Select a topic that can contain quizzes.");
  if (sourceTopic.id === destinationTopic.id) throw new Error("The quiz is already in this topic.");

  const quizNode = index.quizzes.get(`${sourceTopic.id}/${quizId}`);
  if (!quizNode) throw new Error("The quiz no longer exists in its source topic.");
  const quiz = contentV2QuizSchema.parse(quizNode.fields);
  const destination = contentV2TopicSchema.parse(destinationTopic.fields);
  assertContentV2Relationship(destination.type, quiz.type, "quiz");

  const legacyQuizContainer = path.join(destinationTopic.directory, "quizzes");
  const useQuizContainer = destinationTopic.legacy
    || await fs.stat(legacyQuizContainer).then(stats => stats.isDirectory(), () => false);
  const destinationDirectory = path.join(
    useQuizContainer ? legacyQuizContainer : destinationTopic.directory,
    path.basename(quizNode.directory),
  );
  await fs.access(destinationDirectory).then(
    () => { throw new Error("The destination topic already contains a quiz with this ID."); },
    error => { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; },
  );
  if (useQuizContainer) await fs.mkdir(legacyQuizContainer, { recursive: true });

  await fs.rename(quizNode.directory, destinationDirectory);
  const movedNode = {
    ...quizNode,
    directory: destinationDirectory,
    manifestPath: path.join(destinationDirectory, path.basename(quizNode.manifestPath)),
    parentTopicId: destinationTopic.id,
  };
  try {
    await writeContentV3Node(movedNode, { ...quiz, topicId: destinationTopic.id });
  } catch (cause) {
    await fs.rename(destinationDirectory, quizNode.directory).catch(() => undefined);
    throw cause;
  }
  return destinationTopicPath;
}
