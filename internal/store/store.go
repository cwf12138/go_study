package store

import (
	"context"
	"time"

	"github.com/example/studyflow/internal/domain"
)

type TaskFilter struct {
	Status   domain.TaskStatus
	GoalID   string
	DueUntil *time.Time
}

type TodoFilter struct {
	ListID string
	Status domain.TodoStatus
}

// Repository is deliberately domain-oriented. A PostgreSQL, SQLite or remote
// implementation can replace Memory without changing the service layer.
type Repository interface {
	ListTextClips(context.Context, string) ([]domain.TextClip, error)
	SaveTextClip(context.Context, domain.TextClip, int, bool) (domain.TextClip, error)
	PurgeTextClip(context.Context, string, string, int, time.Time) error
	ListParcels(context.Context, string) ([]domain.Parcel, error)
	SaveParcel(context.Context, domain.Parcel, int) (domain.Parcel, error)
	ListImportantDays(context.Context, string) ([]domain.ImportantDay, error)
	SaveImportantDay(context.Context, domain.ImportantDay, int) (domain.ImportantDay, error)
	ListWhiteboards(context.Context, string) ([]domain.Whiteboard, error)
	SaveWhiteboard(context.Context, domain.Whiteboard, int) (domain.Whiteboard, error)
	ListSplits(context.Context, string) ([]domain.SplitGroup, error)
	SplitByID(context.Context, string, string) (domain.SplitGroup, error)
	SaveSplit(context.Context, domain.SplitGroup, int) (domain.SplitGroup, error)
	ListCare(context.Context, string) ([]domain.CareItem, error)
	CareByID(context.Context, string, string) (domain.CareItem, error)
	SaveCare(context.Context, domain.CareItem, int) (domain.CareItem, error)
	ListMeals(context.Context, string) ([]domain.MealEntry, error)
	ListFitness(context.Context, string) ([]domain.FitnessEntry, error)
	ListNutrition(context.Context, string) ([]domain.NutritionEntry, error)
	NutritionByID(context.Context, string, string) (domain.NutritionEntry, error)
	SaveNutrition(context.Context, domain.NutritionEntry, int) (domain.NutritionEntry, error)
	FitnessByID(context.Context, string, string) (domain.FitnessEntry, error)
	SaveFitness(context.Context, domain.FitnessEntry, int) (domain.FitnessEntry, error)
	SaveMeal(context.Context, domain.MealEntry, int) (domain.MealEntry, error)
	CollectMealShopping(context.Context, string, []string, []string, time.Time) (domain.MealShoppingResult, error)
	ListSubscriptions(context.Context, string) ([]domain.Subscription, error)
	SaveSubscription(context.Context, domain.Subscription, int) (domain.Subscription, error)
	ListKeepsakes(context.Context, string) ([]domain.Keepsake, error)
	ListLedger(context.Context, string) ([]domain.LedgerEntry, error)
	ListInventory(context.Context, string) ([]domain.InventoryItem, error)
	ListShopping(context.Context, string) ([]domain.ShoppingItem, error)
	ListBookmarks(context.Context, string) ([]domain.Bookmark, error)
	SaveBookmark(context.Context, domain.Bookmark, int) (domain.Bookmark, error)
	SaveShopping(context.Context, domain.ShoppingItem, int) (domain.ShoppingItem, error)
	SaveInventory(context.Context, domain.InventoryItem, int) (domain.InventoryItem, error)
	ListProjects(context.Context, string) ([]domain.Project, error)
	ListTravelPlans(context.Context, string) ([]domain.TravelPlan, error)
	SaveTravelPlan(context.Context, domain.TravelPlan, int) (domain.TravelPlan, error)
	SaveProject(context.Context, domain.Project, int) (domain.Project, error)
	SaveLedger(context.Context, domain.LedgerEntry, int) (domain.LedgerEntry, error)
	SaveKeepsake(context.Context, domain.Keepsake, int) (domain.Keepsake, error)
	CreateHabit(context.Context, domain.Habit) error
	EditHabit(context.Context, string, string, string, string, time.Time) (domain.Habit, error)
	HabitByID(context.Context, string) (domain.Habit, error)
	ListHabits(context.Context, string) ([]domain.Habit, error)
	CreateExploration(context.Context, domain.Exploration) error
	UpdateCheckin(context.Context, domain.Exploration) (domain.Exploration, error)
	DeleteCheckin(context.Context, string, string) error
	SaveDailyCard(context.Context, domain.Exploration, *bool, *string) (domain.Exploration, error)
	ListExplorations(context.Context, string) ([]domain.Exploration, error)
	CompleteExploration(context.Context, string, string, string, time.Time) (domain.Exploration, error)
	SetHabitArchived(context.Context, string, string, bool, time.Time) (domain.Habit, error)
	SetHabitCheck(context.Context, string, string, string, bool, time.Time) (domain.Habit, error)
	CreateUser(context.Context, domain.User) error
	UserByID(context.Context, string) (domain.User, error)
	UserByEmail(context.Context, string) (domain.User, error)

	CreateGoal(context.Context, domain.Goal) error
	GoalByID(context.Context, string) (domain.Goal, error)
	UpdateGoal(context.Context, domain.Goal) error
	DeleteGoal(context.Context, string) error
	ListGoals(context.Context, string) ([]domain.Goal, error)

	UpsertMoodEntry(context.Context, domain.MoodEntry) error
	MoodEntryByDate(context.Context, string, string) (domain.MoodEntry, error)
	ListMoodEntries(context.Context, string, string) ([]domain.MoodEntry, error)
	ListAllMoodEntries(context.Context, string) ([]domain.MoodEntry, error)
	DeleteMoodEntry(context.Context, string, string) error

	CreateTask(context.Context, domain.StudyTask) error
	TaskByID(context.Context, string) (domain.StudyTask, error)
	UpdateTask(context.Context, domain.StudyTask) error
	DeleteTask(context.Context, string) error
	ListTasks(context.Context, string, TaskFilter) ([]domain.StudyTask, error)

	CreateTodoList(context.Context, domain.TodoList) error
	TodoListByID(context.Context, string) (domain.TodoList, error)
	DeleteTodoList(context.Context, string) error
	ListTodoLists(context.Context, string) ([]domain.TodoList, error)
	CreateTodo(context.Context, domain.TodoItem) error
	TodoByID(context.Context, string) (domain.TodoItem, error)
	UpdateTodo(context.Context, domain.TodoItem) error
	DeleteTodo(context.Context, string) error
	ListTodos(context.Context, string, TodoFilter) ([]domain.TodoItem, error)

	CreateCalendarEvent(context.Context, domain.CalendarEvent) error
	CalendarEventByID(context.Context, string) (domain.CalendarEvent, error)
	UpdateCalendarEvent(context.Context, domain.CalendarEvent) error
	DeleteCalendarEvent(context.Context, string) error
	ListCalendarEvents(context.Context, string) ([]domain.CalendarEvent, error)

	CreateWordBook(context.Context, domain.WordBook) error
	WordBookByID(context.Context, string) (domain.WordBook, error)
	ListWordBooks(context.Context, string) ([]domain.WordBook, error)
	CreateVocabularyWord(context.Context, domain.VocabularyWord) error
	CreateVocabularyWords(context.Context, []domain.VocabularyWord) error
	VocabularyWordByID(context.Context, string) (domain.VocabularyWord, error)
	DeleteVocabularyWord(context.Context, string) error
	ListVocabularyWords(context.Context, string, string) ([]domain.VocabularyWord, error)
	ApplyVocabularyReview(context.Context, domain.VocabularyWord, domain.VocabularyReview) error
	ListVocabularyReviews(context.Context, string, time.Time) ([]domain.VocabularyReview, error)

	UpsertPlannerPreferences(context.Context, domain.PlannerPreferences) error
	PlannerPreferences(context.Context, string) (domain.PlannerPreferences, error)
	CreatePlanBlock(context.Context, domain.StudyPlanBlock) error
	PlanBlockByID(context.Context, string) (domain.StudyPlanBlock, error)
	UpdatePlanBlock(context.Context, domain.StudyPlanBlock) error
	DeletePlanBlock(context.Context, string) error
	ListPlanBlocks(context.Context, string, time.Time, time.Time) ([]domain.StudyPlanBlock, error)
	ReplaceGeneratedPlanBlocks(context.Context, string, time.Time, time.Time, []domain.StudyPlanBlock) error
	UpsertPlannerReport(context.Context, domain.PlannerReport) error
	PlannerReport(context.Context, string, string) (domain.PlannerReport, error)
	ListPlannerReports(context.Context, string) ([]domain.PlannerReport, error)
	UpsertWeeklyReflection(context.Context, domain.WeeklyReflection) error
	WeeklyReflection(context.Context, string, string) (domain.WeeklyReflection, error)
	ListWeeklyReflections(context.Context, string) ([]domain.WeeklyReflection, error)

	CreateKnowledgeNote(context.Context, domain.KnowledgeNote) error
	KnowledgeNoteByID(context.Context, string) (domain.KnowledgeNote, error)
	UpdateKnowledgeNote(context.Context, domain.KnowledgeNote) error
	DeleteKnowledgeNote(context.Context, string) error
	ListKnowledgeNotes(context.Context, string) ([]domain.KnowledgeNote, error)

	CreateMemoFolder(context.Context, domain.MemoFolder) error
	MemoFolderByID(context.Context, string) (domain.MemoFolder, error)
	UpdateMemoFolder(context.Context, domain.MemoFolder) error
	DeleteMemoFolder(context.Context, string) error
	ListMemoFolders(context.Context, string) ([]domain.MemoFolder, error)
	CreateMemoNote(context.Context, domain.MemoNote) error
	MemoNoteByID(context.Context, string) (domain.MemoNote, error)
	UpdateMemoNote(context.Context, domain.MemoNote) error
	DeleteMemoNote(context.Context, string) error
	ListMemoNotes(context.Context, string) ([]domain.MemoNote, error)

	CreateEnglishReading(context.Context, domain.EnglishReading) error
	EnglishReadingByID(context.Context, string) (domain.EnglishReading, error)
	UpdateEnglishReading(context.Context, domain.EnglishReading) error
	DeleteEnglishReading(context.Context, string) error
	ListEnglishReadings(context.Context, string) ([]domain.EnglishReading, error)

	CreateEBookReading(context.Context, domain.EBookReading) error
	EBookReadingByID(context.Context, string) (domain.EBookReading, error)
	UpdateEBookReading(context.Context, domain.EBookReading) error
	DeleteEBookReading(context.Context, string) error
	ListEBookReadings(context.Context, string) ([]domain.EBookReading, error)
	UpsertClassicalStudy(context.Context, domain.ClassicalStudy) error
	ClassicalStudyByWork(context.Context, string, string) (domain.ClassicalStudy, error)
	ListClassicalStudies(context.Context, string) ([]domain.ClassicalStudy, error)

	CreateFocusSession(context.Context, domain.FocusSession) error
	FocusSessionByID(context.Context, string) (domain.FocusSession, error)
	ActiveFocusSession(context.Context, string) (domain.FocusSession, error)
	UpdateFocusSession(context.Context, domain.FocusSession) error
	ListFocusSessions(context.Context, string, time.Time) ([]domain.FocusSession, error)
}
